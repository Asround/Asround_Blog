/**
 * Cloudflare Pages Function: /assets/music/:file
 *
 * Cloudflare Pages static assets ignore the `Range` request header and always
 * reply with the full file (200 OK, no `Accept-Ranges` / `Content-Range`).
 * Without 206 Partial Content, Chromium exposes `audio.seekable = [[0, 0]]`
 * and any `currentTime` assignment is clamped back to 0.
 *
 * This function reads the static asset through `env.ASSETS.fetch()` and
 * implements RFC 9110 single-range responses itself. Open-ended ranges
 * (`bytes=start-`) are capped at 2 MiB so `preload="metadata"` and first play
 * only transfer a short chunk; the browser fetches more ranges on demand.
 */

const AUDIO_EXTENSIONS = new Set([".m4a", ".mp3", ".ogg", ".wav", ".flac"]);
export const MAX_OPEN_RANGE_CHUNK = 2 * 1024 * 1024;
const CACHE_CONTROL = "public, max-age=2592000";

function extensionOf(name) {
	const dot = name.lastIndexOf(".");
	return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

/**
 * Parse a single-range `Range: bytes=...` header.
 *
 * - `bytes=start-end`     → start..min(end, totalSize - 1)
 * - `bytes=start-`        → start..min(start + maxOpenChunk - 1, totalSize - 1)
 * - `bytes=-suffixLength` → max(0, totalSize - suffixLength)..totalSize - 1
 *
 * Returns `null` for malformed or unsatisfiable ranges (caller replies 416).
 *
 * @param {string | null | undefined} rangeHeader
 * @param {number} totalSize
 * @param {number} [maxOpenChunk]
 * @returns {{ start: number, end: number } | null}
 */
export function parseByteRange(rangeHeader, totalSize, maxOpenChunk = MAX_OPEN_RANGE_CHUNK) {
	if (typeof rangeHeader !== "string") return null;
	if (!Number.isSafeInteger(totalSize) || totalSize <= 0) return null;
	const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
	if (!match) return null;
	const [, rawStart, rawEnd] = match;
	if (!rawStart && !rawEnd) return null;

	if (!rawStart) {
		const suffix = Number(rawEnd);
		if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
		const start = Math.max(0, totalSize - suffix);
		return { start, end: totalSize - 1 };
	}

	const start = Number(rawStart);
	if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) return null;

	if (!rawEnd) {
		const chunk = Number.isFinite(maxOpenChunk) && maxOpenChunk > 0 ? Math.floor(maxOpenChunk) : MAX_OPEN_RANGE_CHUNK;
		return { start, end: Math.min(start + chunk - 1, totalSize - 1) };
	}

	const requestedEnd = Number(rawEnd);
	if (!Number.isSafeInteger(requestedEnd) || requestedEnd < start) return null;
	return { start, end: Math.min(requestedEnd, totalSize - 1) };
}

/** Extract the single `<file>` segment of `/assets/music/<file>`, or null for anything else. */
function musicFileName(request) {
	let pathname;
	try {
		pathname = decodeURIComponent(new URL(request.url).pathname);
	} catch {
		return null;
	}
	const segments = pathname.split("/").filter(Boolean);
	if (segments.length !== 3 || segments[0] !== "assets" || segments[1] !== "music") return null;
	const fileName = segments[2];
	if (!fileName || fileName.includes("/") || fileName.includes("\\")) return null;
	return fileName;
}

export async function onRequest(context) {
	const { request, env } = context;
	const fileName = musicFileName(request);
	const ext = fileName ? extensionOf(fileName) : "";
	if (!fileName || !AUDIO_EXTENSIONS.has(ext)) return env.ASSETS.fetch(request);

	const method = request.method.toUpperCase();
	if (method !== "GET" && method !== "HEAD") {
		return new Response("Method Not Allowed", {
			status: 405,
			headers: { Allow: "GET, HEAD" },
		});
	}

	// Read the asset without Range so the upstream response is always the full file.
	const assetRequest = new Request(new URL(request.url).toString(), { method: "GET" });
	const assetResponse = await env.ASSETS.fetch(assetRequest);
	if (!assetResponse.ok) return assetResponse;

	const arrayBuffer = await assetResponse.arrayBuffer();
	const totalSize = arrayBuffer.byteLength;

	const headers = new Headers();
	const upstreamType = assetResponse.headers.get("Content-Type");
	headers.set("Content-Type", upstreamType || (ext === ".m4a" ? "audio/mp4" : "application/octet-stream"));
	headers.set("Accept-Ranges", "bytes");
	headers.set("Cache-Control", CACHE_CONTROL);
	const etag = assetResponse.headers.get("ETag");
	if (etag) headers.set("ETag", etag);

	const rangeHeader = request.headers.get("Range");
	if (!rangeHeader) {
		headers.set("Content-Length", String(totalSize));
		return new Response(method === "HEAD" ? null : arrayBuffer, { status: 200, headers });
	}

	const range = parseByteRange(rangeHeader, totalSize, MAX_OPEN_RANGE_CHUNK);
	if (!range) {
		const errorHeaders = new Headers(headers);
		errorHeaders.delete("Content-Length");
		errorHeaders.set("Content-Range", `bytes */${totalSize}`);
		return new Response(null, { status: 416, headers: errorHeaders });
	}

	headers.set("Content-Range", `bytes ${range.start}-${range.end}/${totalSize}`);
	headers.set("Content-Length", String(range.end - range.start + 1));
	const body = method === "HEAD" ? null : arrayBuffer.slice(range.start, range.end + 1);
	return new Response(body, { status: 206, headers });
}
