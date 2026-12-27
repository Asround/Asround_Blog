import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";

export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

/**
 * 读取 src/config.ts 中 musicPlayer 的对象字面量（不加载站点组件或启动 Vite）。
 * 仅对字面量做 TypeScript 转译，避免正则解析被注释或格式化打断。
 */
export async function parseMusicConfig(source) {
	const tree = ts.createSourceFile("config.ts", source, ts.ScriptTarget.Latest, true);
	let initializer = null;
	for (const statement of tree.statements) {
		if (!ts.isVariableStatement(statement)) continue;
		for (const declaration of statement.declarationList.declarations) {
			if (declaration.name.getText(tree) !== "musicPlayer" || !declaration.initializer) continue;
			initializer = declaration.initializer;
		}
	}
	if (!initializer) return null;
	const compiled = ts.transpileModule(`export default ${initializer.getText(tree)};`, {
		compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
	}).outputText;
	const mod = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
	return mod.default;
}

export async function readMusicConfig(root) {
	const source = await readFile(path.join(root, "src/config.ts"), "utf8");
	return parseMusicConfig(source);
}

/** 提取歌单曲目的 title / artist 字符（用于字体子集，不发网络请求）。 */
export function collectLocalPlaylistChars(playlist) {
	const chars = new Set();
	if (!Array.isArray(playlist)) return chars;
	for (const song of playlist) {
		if (!song || typeof song !== "object") continue;
		for (const field of ["title", "name", "artist", "author"]) {
			const value = song[field];
			if (typeof value !== "string") continue;
			for (const char of value) chars.add(char);
		}
	}
	return chars;
}

/**
 * 返回 config 中音乐歌单应纳入字体子集的字符集合。
 * 本地模式（或存在 localPlaylist）直接离线解析；meting 模式返回 null 交给调用方请求 API。
 */
export function getLocalPlaylistChars(config) {
	if (!config) return new Set();
	const playlist = Array.isArray(config.localPlaylist) ? config.localPlaylist : [];
	if (config.mode === "local" || playlist.length > 0) {
		return collectLocalPlaylistChars(playlist);
	}
	return null;
}

/* ------------------------- MP4 codec inspection ------------------------- */

function readBoxes(buffer, start, end) {
	const boxes = [];
	let offset = start;
	while (offset + 8 <= end) {
		let size = buffer.readUInt32BE(offset);
		const type = buffer.toString("latin1", offset + 4, offset + 8);
		let header = 8;
		if (size === 1) {
			if (offset + 16 > end) break;
			size = Number(buffer.readBigUInt64BE(offset + 8));
			header = 16;
		} else if (size === 0) {
			size = end - offset;
		}
		if (size < header || offset + size > end) break;
		boxes.push({ type, dataStart: offset + header, end: offset + size });
		offset += size;
	}
	return boxes;
}

function findBox(buffer, start, end, pathTypes) {
	const [head, ...rest] = pathTypes;
	for (const box of readBoxes(buffer, start, end)) {
		if (box.type !== head) continue;
		if (!rest.length) return box;
		// meta 是 fullbox：跳过 4 字节 version/flags
		const dataStart = head === "meta" ? box.dataStart + 4 : box.dataStart;
		const hit = findBox(buffer, dataStart, box.end, rest);
		if (hit) return hit;
	}
	return null;
}

/**
 * 读取 MP4/M4A 的 stsd 样本描述编码（例如 mp4a / alac）。
 * 文件不是有效 MP4 或缺少 stsd 时返回空数组。
 */
export function inspectM4aCodecs(buffer) {
	if (!Buffer.isBuffer(buffer) || buffer.length < 12) return { codecs: [], stsdFound: false };
	const moov = readBoxes(buffer, 0, buffer.length).find((box) => box.type === "moov");
	if (!moov) return { codecs: [], stsdFound: false };
	const codecs = new Set();
	let stsdFound = false;
	for (const trak of readBoxes(buffer, moov.dataStart, moov.end)) {
		if (trak.type !== "trak") continue;
		const stsd = findBox(buffer, trak.dataStart, trak.end, ["mdia", "minf", "stbl", "stsd"]);
		if (!stsd) continue;
		stsdFound = true;
		// stsd: 4 字节 version/flags + 4 字节 entry_count，之后是样本条目
		if (stsd.dataStart + 8 > stsd.end) continue;
		for (const entry of readBoxes(buffer, stsd.dataStart + 8, stsd.end)) {
			codecs.add(entry.type);
		}
	}
	return { codecs: [...codecs], stsdFound };
}

/* --------------------------- local playlist audit --------------------------- */

async function inspectPublicFile(root, url, field, index, issues, kind) {
	if (typeof url !== "string" || !url.trim()) return null;
	const value = url.trim();
	if (!value.startsWith("/")) return null;
	let clean;
	try {
		clean = decodeURIComponent(value.split(/[?#]/, 1)[0]);
	} catch {
		issues.push({ code: "music-path", message: `第 ${index + 1} 首 ${field} 路径包含无效的 URL 编码: ${value}` });
		return null;
	}
	if (/[\\\u0000-\u001f]/.test(clean) || clean.split("/").some((part) => part === "..")) {
		issues.push({ code: "music-path", message: `第 ${index + 1} 首 ${field} 路径不合法: ${value}` });
		return null;
	}
	const absolute = path.resolve(root, "public", "." + clean);
	const publicDir = path.resolve(root, "public") + path.sep;
	if (!absolute.startsWith(publicDir)) {
		issues.push({ code: "music-path", message: `第 ${index + 1} 首 ${field} 路径超出 public 目录: ${value}` });
		return null;
	}
	let info;
	try {
		info = await stat(absolute);
	} catch {
		issues.push({ code: "music-missing", message: `第 ${index + 1} 首 ${kind} 文件不存在: public${clean}` });
		return null;
	}
	if (!info.isFile() || info.size === 0) {
		issues.push({ code: "music-missing", message: `第 ${index + 1} 首 ${kind} 文件为空或不是普通文件: public${clean}` });
		return null;
	}
	return { absolute, size: info.size, clean };
}

/**
 * 校验本地音乐配置：曲目字段、public 文件存在、单文件 < 25 MiB、.m4a 编码为 mp4a 且不含 alac。
 * 可选 configSource 用于单测直接注入配置文本。
 */
export async function auditLocalMusic({ root, configSource } = {}) {
	if (!root) throw new Error("auditLocalMusic 需要 root 参数");
	const source = configSource ?? (await readFile(path.join(root, "src/config.ts"), "utf8"));
	const config = await parseMusicConfig(source);
	const issues = [];
	if (!config) {
		issues.push({ code: "music-config", message: "src/config.ts 中缺少 musicPlayer 配置" });
		return { checked: false, issues, trackCount: 0, totalAudioBytes: 0, tracks: [] };
	}
	if (config.enable !== true || config.mode !== "local") {
		return { checked: false, issues, trackCount: 0, totalAudioBytes: 0, tracks: [] };
	}
	const playlist = Array.isArray(config.localPlaylist) ? config.localPlaylist : [];
	if (playlist.length === 0) {
		issues.push({ code: "music-empty", message: "mode 为 local 时 localPlaylist 至少需要 1 首曲目" });
	}
	let totalAudioBytes = 0;
	const tracks = [];
	for (const [index, track] of playlist.entries()) {
		if (!track || typeof track !== "object") {
			issues.push({ code: "music-track", message: `第 ${index + 1} 首曲目不是有效对象` });
			continue;
		}
		const label = typeof track.title === "string" && track.title.trim() ? track.title.trim() : `#${index + 1}`;
		for (const field of ["title", "artist", "url"]) {
			if (typeof track[field] !== "string" || !track[field].trim()) {
				issues.push({ code: "music-field", message: `第 ${index + 1} 首（${label}）缺少非空 ${field}` });
			}
		}
		// duration 为可选静态时长（秒）；出现时必须为正的有限数值，供歌单首帧直接显示时长。
		let duration = null;
		if (track.duration !== undefined) {
			const value = Number(track.duration);
			if (!Number.isFinite(value) || value <= 0) {
				issues.push({ code: "music-duration", message: `第 ${index + 1} 首（${label}）duration 应为大于 0 的秒数，实测: ${String(track.duration)}` });
			} else {
				duration = value;
			}
		}
		const audio = await inspectPublicFile(root, track.url, "url", index, issues, "音频");
		const cover = await inspectPublicFile(root, track.cover, "cover", index, issues, "封面");
		let codecs = null;
		if (audio) {
			totalAudioBytes += audio.size;
			if (audio.size >= MAX_AUDIO_BYTES) {
				issues.push({
					code: "music-too-large",
					message: `第 ${index + 1} 首音频 ${audio.clean} 体积 ${(audio.size / 1024 / 1024).toFixed(2)} MiB，超过 Cloudflare Pages 25 MiB 限制`,
				});
			}
			if (audio.absolute.toLowerCase().endsWith(".m4a")) {
				const buffer = await readFile(audio.absolute);
				const inspected = inspectM4aCodecs(buffer);
				codecs = inspected.codecs;
				if (!inspected.stsdFound || !codecs.includes("mp4a") || codecs.includes("alac")) {
					issues.push({
						code: "music-codec",
						message: `第 ${index + 1} 首 ${audio.clean} 编码应包含 mp4a 且不能是 alac，实测: ${codecs.length ? codecs.join(", ") : "未找到 stsd"}`,
					});
				}
			}
		}
		tracks.push({
			title: label,
			url: typeof track.url === "string" ? track.url : "",
			duration,
			audioBytes: audio?.size ?? 0,
			coverBytes: cover?.size ?? 0,
			codecs,
		});
	}
	return { checked: true, issues, trackCount: playlist.length, totalAudioBytes, tracks };
}
