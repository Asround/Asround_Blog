import assert from "node:assert/strict";
import test from "node:test";
import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	MAX_AUDIO_BYTES,
	auditLocalMusic,
	collectLocalPlaylistChars,
	getLocalPlaylistChars,
	inspectM4aCodecs,
	readMusicConfig,
} from "./music-playlist.mjs";
import {
	MAX_OPEN_RANGE_CHUNK,
	onRequest,
	parseByteRange,
} from "../functions/assets/music/[file].js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function box(type, payload) {
	const header = Buffer.alloc(8);
	header.writeUInt32BE(8 + payload.length, 0);
	header.write(type, 4, "latin1");
	return Buffer.concat([header, payload]);
}

function makeM4a(codecs) {
	const entries = codecs.map((codec) => box(codec, Buffer.alloc(16)));
	const stsdHeader = Buffer.alloc(8);
	stsdHeader.writeUInt32BE(1, 4); // entry_count
	const stsd = box("stsd", Buffer.concat([stsdHeader, ...entries]));
	const moov = box("moov", box("trak", box("mdia", box("minf", box("stbl", stsd)))));
	return Buffer.concat([box("ftyp", Buffer.from("M4A ")), moov]);
}

function configSource(playlist, { enable = true, mode = "local" } = {}) {
	return `export const musicPlayer = {\n\tenable: ${enable},\n\tmode: "${mode}" as "meting" | "local",\n\tmetingApi: "https://api.injahow.cn/meting/?server=:server&type=:type&id=:id&r=:r",\n\tid: "17742058095",\n\tserver: "netease",\n\ttype: "playlist",\n\tlocalPlaylist: ${JSON.stringify(playlist)},\n};\n`;
}

function fixture(playlist, options = {}) {
	const root = mkdtempSync(join(tmpdir(), "asround-music-test-"));
	mkdirSync(join(root, "src"), { recursive: true });
	mkdirSync(join(root, "public", "assets", "music", "cover"), { recursive: true });
	writeFileSync(join(root, "src", "config.ts"), configSource(playlist, options), "utf8");
	for (const track of playlist) {
		if (track.audioBytes !== undefined && typeof track.url === "string" && track.url.startsWith("/")) {
			const target = join(root, "public", track.url);
			mkdirSync(dirname(target), { recursive: true });
			if (track.audioBytes === "truncate") {
				const fd = openSync(target, "w");
				ftruncateSync(fd, MAX_AUDIO_BYTES + 1);
				closeSync(fd);
			} else {
				writeFileSync(target, track.audioPayload ?? makeM4a(track.codecs ?? ["mp4a"]));
			}
		}
		if (track.cover !== undefined && typeof track.cover === "string" && track.cover.startsWith("/") && track.withCover !== false) {
			const target = join(root, "public", track.cover);
			mkdirSync(dirname(target), { recursive: true });
			writeFileSync(target, Buffer.from("RIFFxxxxWEBP"));
		}
	}
	return {
		root,
		cleanup() {
			rmSync(root, { recursive: true, force: true });
		},
	};
}

function track(name, extra = {}) {
	return {
		title: `Track ${name}`,
		artist: "Tester",
		url: `/assets/music/${name}.m4a`,
		cover: `/assets/music/cover/${name}.webp`,
		audioBytes: 1024,
		...extra,
	};
}

function cleanTracks(playlist) {
	return playlist.map(({ audioBytes, audioPayload, codecs, withCover, ...rest }) => rest);
}

async function auditFixture(playlist, options = {}) {
	const fx = fixture(playlist, options);
	try {
		const source = configSource(cleanTracks(playlist), options);
		return await auditLocalMusic({ root: fx.root, configSource: source });
	} finally {
		fx.cleanup();
	}
}

test("正常本地歌单通过并统计曲目数与总音频体积", async () => {
	const result = await auditFixture([track("one"), track("two")]);
	assert.equal(result.checked, true);
	assert.equal(result.issues.length, 0, JSON.stringify(result.issues));
	assert.equal(result.trackCount, 2);
	assert.equal(result.totalAudioBytes, result.tracks.reduce((sum, item) => sum + item.audioBytes, 0));
	assert.ok(result.totalAudioBytes > 0);
	assert.deepEqual(result.tracks.map((item) => item.codecs), [["mp4a"], ["mp4a"]]);
});

test("空 localPlaylist 失败", async () => {
	const result = await auditFixture([]);
	assert.equal(result.checked, true);
	assert.ok(result.issues.some((issue) => issue.code === "music-empty"));
});

test("缺少 title/artist/url 或音频、封面文件失败", async () => {
	const missingAudio = await auditFixture([track("ghost", { audioBytes: undefined })]);
	assert.ok(missingAudio.issues.some((issue) => issue.code === "music-missing" && /音频/.test(issue.message)));

	const missingCover = await auditFixture([track("no-cover", { withCover: false })]);
	assert.ok(missingCover.issues.some((issue) => issue.code === "music-missing" && /封面/.test(issue.message)));

	const missingFields = await auditFixture([track("fields", { title: " ", artist: "" })]);
	assert.ok(missingFields.issues.some((issue) => issue.code === "music-field" && /title/.test(issue.message)));
	assert.ok(missingFields.issues.some((issue) => issue.code === "music-field" && /artist/.test(issue.message)));
});

test("音频超过 25 MiB 失败", async () => {
	const result = await auditFixture([track("huge", { audioBytes: "truncate" })]);
	assert.ok(result.issues.some((issue) => issue.code === "music-too-large"), JSON.stringify(result.issues));
});

test("alac 编码或含 alac 轨道的 .m4a 失败，mp4a 通过", async () => {
	const alac = await auditFixture([track("lossless", { codecs: ["alac"] })]);
	assert.ok(alac.issues.some((issue) => issue.code === "music-codec"), JSON.stringify(alac.issues));

	const mixed = await auditFixture([track("mixed", { codecs: ["alac", "mp4a"] })]);
	assert.ok(mixed.issues.some((issue) => issue.code === "music-codec"), JSON.stringify(mixed.issues));

	const mp4a = await auditFixture([track("aac", { codecs: ["mp4a"] })]);
	assert.equal(mp4a.issues.length, 0, JSON.stringify(mp4a.issues));
});

test("inspectM4aCodecs 直接解析真实 MP4 盒并识别编码", () => {
	assert.deepEqual(inspectM4aCodecs(makeM4a(["mp4a"])).codecs, ["mp4a"]);
	assert.deepEqual(inspectM4aCodecs(makeM4a(["alac"])).codecs, ["alac"]);
	assert.deepEqual(inspectM4aCodecs(Buffer.from("not-an-mp4")).codecs, []);
});

test("字体子集字符提取覆盖 localPlaylist 的 title/artist（含 Lumière à l'Aube）", async () => {
	const playlist = [
		{ title: "Lumière - Lumière à l'Aube", artist: "Lorien Testard", url: "/assets/music/lumiere-a-laube.m4a" },
		{ title: "中文歌名测试", artist: "歌手", url: "/assets/music/zh.m4a" },
	];
	const chars = collectLocalPlaylistChars(playlist);
	for (const char of "Lumièreàl'AubeLorienTestard中文歌名测试歌手") {
		assert.ok(chars.has(char), `missing char ${char}`);
	}
	assert.equal(getLocalPlaylistChars({ mode: "meting", localPlaylist: playlist }).size, chars.size);
	assert.equal(getLocalPlaylistChars({ mode: "local", localPlaylist: playlist }).size, chars.size);
	assert.equal(getLocalPlaylistChars({ mode: "meting", localPlaylist: [] }), null);
});

test("真实 config.ts 与真实音频/封面通过校验，且字体字符包含本地歌单全部文案", async () => {
	const config = await readMusicConfig(ROOT);
	assert.equal(config.mode, "local");
	assert.ok(Array.isArray(config.localPlaylist) && config.localPlaylist.length >= 1);
	const chars = getLocalPlaylistChars(config);
	assert.ok(chars instanceof Set);
	for (const song of config.localPlaylist) {
		for (const char of `${song.title}${song.artist}`) {
			assert.ok(chars.has(char), `字体字符集缺少 ${char}（${song.title}）`);
		}
	}
	assert.ok(chars.has("è") && chars.has("à"));
	const result = await auditLocalMusic({ root: ROOT });
	assert.equal(result.checked, true);
	assert.equal(result.issues.length, 0, JSON.stringify(result.issues, null, 2));
	assert.equal(result.trackCount, config.localPlaylist.length);
	for (const item of result.tracks) {
		assert.ok(item.audioBytes > 0 && item.audioBytes < MAX_AUDIO_BYTES);
		assert.equal(item.coverBytes > 0, true);
		assert.deepEqual(item.codecs, ["mp4a"]);
		assert.ok(item.duration > 0, `${item.title} 应带静态 duration`);
	}
});

/* ------------------- Cloudflare Pages Function: Range 206 ------------------- */

test("parseByteRange 覆盖闭区间/开放区间封顶/后缀区间/416/非法格式", () => {
	const total = 8_014_297;
	assert.deepEqual(parseByteRange("bytes=0-1023", total), { start: 0, end: 1023 });
	assert.deepEqual(parseByteRange("bytes=0-", total), { start: 0, end: MAX_OPEN_RANGE_CHUNK - 1 });
	assert.deepEqual(parseByteRange("bytes=4000000-", total), {
		start: 4000000,
		end: Math.min(4000000 + MAX_OPEN_RANGE_CHUNK - 1, total - 1),
	});
	assert.deepEqual(parseByteRange("bytes=7000000-", total), { start: 7000000, end: total - 1 });
	assert.deepEqual(parseByteRange("bytes=-512", total), { start: total - 512, end: total - 1 });
	assert.deepEqual(parseByteRange("bytes=-999999999", total), { start: 0, end: total - 1 });
	assert.deepEqual(parseByteRange("bytes=0-999999999", total), { start: 0, end: total - 1 });
	assert.equal(parseByteRange("bytes=8014297-", total), null);
	assert.equal(parseByteRange("bytes=200-100", total), null);
	assert.equal(parseByteRange("bytes=-0", total), null);
	assert.equal(parseByteRange("bytes=0-1,4-5", total), null);
	assert.equal(parseByteRange("items=0-10", total), null);
	assert.equal(parseByteRange("", total), null);
	assert.equal(parseByteRange(null, total), null);
	assert.equal(parseByteRange("bytes=0-10", 0), null);
});

function makeAssetFetch(payload, { calls = [], contentType = "audio/mp4", etag = '"asset-etag"' } = {}) {
	return async (request) => {
		calls.push({ url: request.url, method: request.method, range: request.headers.get("range") });
		return new Response(payload, {
			status: 200,
			headers: { "Content-Type": contentType, ...(etag ? { ETag: etag } : {}) },
		});
	};
}

const AUDIO_URL = "https://example.pages.dev/assets/music/loving-strangers.m4a";
const PAYLOAD = Uint8Array.from({ length: 4096 }, (_, index) => index % 251);

test("Function HEAD 无 Range 返回 200，带 Range 返回 206，且均无 body", async () => {
	const calls = [];
	const response = await onRequest({
		request: new Request(AUDIO_URL, { method: "HEAD" }),
		env: { ASSETS: { fetch: makeAssetFetch(PAYLOAD, { calls }) } },
	});
	assert.equal(response.status, 200);
	assert.equal(response.headers.get("Accept-Ranges"), "bytes");
	assert.equal(response.headers.get("Content-Length"), String(PAYLOAD.length));
	assert.equal(response.headers.get("Cache-Control"), "public, max-age=2592000");
	assert.equal(response.headers.get("Content-Type"), "audio/mp4");
	assert.equal(response.headers.get("ETag"), '"asset-etag"');
	assert.equal(await response.text(), "");
	assert.equal(calls.length, 1);
	assert.equal(calls[0].method, "GET");
	assert.equal(calls[0].range, null);

	const rangedHead = await onRequest({
		request: new Request(AUDIO_URL, { method: "HEAD", headers: { Range: "bytes=0-10" } }),
		env: { ASSETS: { fetch: makeAssetFetch(PAYLOAD) } },
	});
	assert.equal(rangedHead.status, 206);
	assert.equal(rangedHead.headers.get("Accept-Ranges"), "bytes");
	assert.equal(rangedHead.headers.get("Content-Range"), `bytes 0-10/${PAYLOAD.length}`);
	assert.equal(rangedHead.headers.get("Content-Length"), "11");
	assert.equal(rangedHead.headers.get("Cache-Control"), "public, max-age=2592000");
	assert.equal(await rangedHead.text(), "");

	const big = new Uint8Array(3 * 1024 * 1024).fill(3);
	const openHead = await onRequest({
		request: new Request(AUDIO_URL, { method: "HEAD", headers: { Range: "bytes=0-" } }),
		env: { ASSETS: { fetch: makeAssetFetch(big) } },
	});
	assert.equal(openHead.status, 206);
	assert.equal(openHead.headers.get("Content-Range"), `bytes 0-${MAX_OPEN_RANGE_CHUNK - 1}/${big.length}`);
	assert.equal(openHead.headers.get("Content-Length"), String(MAX_OPEN_RANGE_CHUNK));
	assert.equal(await openHead.text(), "");
});

test("Function 无 Range 的 GET 返回 200 整文件+Accept-Ranges", async () => {
	const calls = [];
	const response = await onRequest({
		request: new Request(AUDIO_URL, { method: "GET" }),
		env: { ASSETS: { fetch: makeAssetFetch(PAYLOAD, { calls }) } },
	});
	assert.equal(response.status, 200);
	assert.equal(response.headers.get("Accept-Ranges"), "bytes");
	assert.equal(response.headers.get("Content-Length"), String(PAYLOAD.length));
	assert.deepEqual(new Uint8Array(await response.arrayBuffer()), PAYLOAD);
});

test("Function 带 Range 的 GET 返回 206 + Content-Range + 精确切片", async () => {
	const response = await onRequest({
		request: new Request(AUDIO_URL, { method: "GET", headers: { Range: "bytes=100-199" } }),
		env: { ASSETS: { fetch: makeAssetFetch(PAYLOAD) } },
	});
	assert.equal(response.status, 206);
	assert.equal(response.headers.get("Content-Range"), `bytes 100-199/${PAYLOAD.length}`);
	assert.equal(response.headers.get("Content-Length"), "100");
	assert.equal(response.headers.get("Accept-Ranges"), "bytes");
	assert.equal(response.headers.get("Cache-Control"), "public, max-age=2592000");
	assert.deepEqual(new Uint8Array(await response.arrayBuffer()), PAYLOAD.slice(100, 200));
});

test("Function 开放区间 bytes=0- 按 2 MiB 封顶，超出文件尾时取文件尾", async () => {
	const big = new Uint8Array(3 * 1024 * 1024).fill(7);
	const capped = await onRequest({
		request: new Request(AUDIO_URL, { method: "GET", headers: { Range: "bytes=0-" } }),
		env: { ASSETS: { fetch: makeAssetFetch(big) } },
	});
	assert.equal(capped.status, 206);
	assert.equal(capped.headers.get("Content-Range"), `bytes 0-${MAX_OPEN_RANGE_CHUNK - 1}/${big.length}`);
	assert.equal(capped.headers.get("Content-Length"), String(MAX_OPEN_RANGE_CHUNK));
	assert.equal((await capped.arrayBuffer()).byteLength, MAX_OPEN_RANGE_CHUNK);

	const tail = await onRequest({
		request: new Request(AUDIO_URL, { method: "GET", headers: { Range: "bytes=2097152-" } }),
		env: { ASSETS: { fetch: makeAssetFetch(big) } },
	});
	assert.equal(tail.status, 206);
	assert.equal(tail.headers.get("Content-Range"), `bytes 2097152-${big.length - 1}/${big.length}`);
});

test("Function 越界或非法 Range 返回 416 + Content-Range: bytes */total", async () => {
	for (const header of ["bytes=999999-", "bytes=50-10", "bytes=abc", "bytes=0-1,4-5"]) {
		const response = await onRequest({
			request: new Request(AUDIO_URL, { method: "GET", headers: { Range: header } }),
			env: { ASSETS: { fetch: makeAssetFetch(PAYLOAD) } },
		});
		assert.equal(response.status, 416, header);
		assert.equal(response.headers.get("Content-Range"), `bytes */${PAYLOAD.length}`);
	}
});

test("Function 非音频/子目录/其他方法透传或拒绝", async () => {
	const passthroughResponse = new Response("cover-bytes", { status: 200, headers: { "Content-Type": "image/webp" } });
	let passthroughCalls = 0;
	const env = {
		ASSETS: {
			fetch: async () => {
				passthroughCalls += 1;
				return passthroughResponse.clone();
			},
		},
	};
	for (const path of ["cover/loving-strangers.webp", "notes.txt"]) {
		const response = await onRequest({
			request: new Request(`https://example.pages.dev/assets/music/${path}`, { method: "GET" }),
			env,
		});
		assert.equal(response.status, 200);
		assert.equal(await response.text(), "cover-bytes");
	}
	assert.equal(passthroughCalls, 2);

	const denied = await onRequest({
		request: new Request(AUDIO_URL, { method: "POST" }),
		env,
	});
	assert.equal(denied.status, 405);
	assert.equal(denied.headers.get("Allow"), "GET, HEAD");

	const upstreamMiss = await onRequest({
		request: new Request("https://example.pages.dev/assets/music/missing.m4a", { method: "GET" }),
		env: { ASSETS: { fetch: async () => new Response("Not Found", { status: 404 }) } },
	});
	assert.equal(upstreamMiss.status, 404);
});
