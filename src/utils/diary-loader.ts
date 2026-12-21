import fs from "node:fs";
import path from "node:path";
import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";
import sharp from "sharp";

/** 无时区偏移的随记时间统一按东八区解析。 */
export const DIARY_TIME_ZONE = "Asia/Shanghai";
const SHANGHAI_OFFSET_MINUTES = 8 * 60;
const SHANGHAI_OFFSET_LABEL = "+08:00";
const DIARY_IMAGE_ROUTE = "/images/diary";
const DIARY_FILE_PATTERN = /^\d{4}\.md$/;
const DIARY_DATE_PATTERN =
	/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:?\d{2})?$/;

const markdown = new MarkdownIt({
	html: false,
	breaks: true,
	linkify: false,
	typographer: false,
});

export interface DiaryImage {
	src: string;
	alt: string;
	width: number;
	height: number;
}

export interface DiaryEntry {
	id: number;
	/** 带时区偏移的标准 ISO 时间；无偏移输入统一为 +08:00 */
	date: string;
	/** 毫秒时间戳，用于排序与去重 */
	timestamp: number;
	/** 清理图片后的 Markdown 渲染结果（干净语义 HTML） */
	contentHtml: string;
	/** 从正文抽取的图片，正文 HTML 中不重复输出 */
	images: DiaryImage[];
	/** 相对项目根目录的源文件路径 */
	file: string;
	/** 条目标题所在的 1-based 行号 */
	line: number;
}

export interface LoadDiaryOptions {
	rootDir?: string;
	diaryDir?: string;
	publicDir?: string;
}

export interface ParsedDiaryDate {
	iso: string;
	timestamp: number;
	/** 该时刻在东八区对应的 YYYY-MM-DD，用于短文件名图片补全 */
	shanghaiDate: string;
}

export class DiaryValidationError extends Error {
	file: string;
	line: number;
	detail: string;

	constructor(file: string, line: number, detail: string) {
		super(`${file}:${line} ${detail}`);
		this.name = "DiaryValidationError";
		this.file = file;
		this.line = line;
		this.detail = detail;
	}
}

/** 解析 `YYYY-MM-DD HH:mm[ :ss]` 或带时区偏移的 ISO 时间。 */
export function parseDiaryDateValue(raw: string): ParsedDiaryDate {
	const value = raw.trim();
	const match = DIARY_DATE_PATTERN.exec(value);
	if (!match) {
		throw new Error(
			`时间格式应为 YYYY-MM-DD HH:mm[ :ss]，或带时区偏移的 ISO 时间；实际为「${value}」`,
		);
	}
	const [
		,
		yearText,
		monthText,
		dayText,
		hourText,
		minuteText,
		secondText = "00",
		zoneText,
	] = match;
	const year = Number(yearText);
	const month = Number(monthText);
	const day = Number(dayText);
	const hour = Number(hourText);
	const minute = Number(minuteText);
	const second = Number(secondText);

	if (month < 1 || month > 12) {
		throw new Error(`月份必须在 01-12 之间：「${value}」`);
	}
	if (day < 1 || day > 31) {
		throw new Error(`日期必须在 01-31 之间：「${value}」`);
	}
	if (hour < 0 || hour > 23) {
		throw new Error(`小时必须在 00-23 之间：「${value}」`);
	}
	if (minute < 0 || minute > 59) {
		throw new Error(`分钟必须在 00-59 之间：「${value}」`);
	}
	if (second < 0 || second > 59) {
		throw new Error(`秒必须在 00-59 之间：「${value}」`);
	}

	let offsetMinutes = SHANGHAI_OFFSET_MINUTES;
	let zoneLabel = SHANGHAI_OFFSET_LABEL;
	if (zoneText) {
		if (/^z$/i.test(zoneText)) {
			offsetMinutes = 0;
			zoneLabel = "+00:00";
		} else {
			const sign = zoneText[0] === "-" ? -1 : 1;
			const digits = zoneText.slice(1).replace(":", "");
			const zoneHours = Number(digits.slice(0, 2));
			const zoneMinutes = Number(digits.slice(2, 4));
			if (zoneHours > 23 || zoneMinutes > 59) {
				throw new Error(`时区偏移非法：「${value}」`);
			}
			offsetMinutes = sign * (zoneHours * 60 + zoneMinutes);
			zoneLabel = `${zoneText[0]}${String(zoneHours).padStart(2, "0")}:${String(zoneMinutes).padStart(2, "0")}`;
		}
	}

	const wall = new Date(0);
	wall.setUTCFullYear(year, month - 1, day);
	wall.setUTCHours(hour, minute, second, 0);
	if (
		wall.getUTCFullYear() !== year ||
		wall.getUTCMonth() !== month - 1 ||
		wall.getUTCDate() !== day ||
		wall.getUTCHours() !== hour ||
		wall.getUTCMinutes() !== minute ||
		wall.getUTCSeconds() !== second
	) {
		throw new Error(`日期在日历上不存在：「${value}」`);
	}

	const timestamp = wall.getTime() - offsetMinutes * 60_000;
	const shanghai = new Date(timestamp + SHANGHAI_OFFSET_MINUTES * 60_000);
	const shanghaiDate = `${shanghai.getUTCFullYear()}-${String(shanghai.getUTCMonth() + 1).padStart(2, "0")}-${String(shanghai.getUTCDate()).padStart(2, "0")}`;
	const iso = `${yearText}-${monthText}-${dayText}T${hourText}:${minuteText}:${secondText}${zoneLabel}`;

	return { iso, timestamp, shanghaiDate };
}

type RawDiaryEntry = {
	heading: string;
	line: number;
	bodyStartLine: number;
	body: string;
};

/** 按 `## ` 二级标题切分；忽略代码块 fence 内的 `## ` 与首个标题前的前导内容。 */
function splitDiarySource(source: string): RawDiaryEntry[] {
	const normalized = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
	const lines = normalized.split("\n");
	const entries: RawDiaryEntry[] = [];
	let current: { heading: string; line: number; bodyLines: string[] } | null = null;
	let fence: { char: string; length: number } | null = null;

	const flush = () => {
		if (!current) return;
		entries.push({
			heading: current.heading,
			line: current.line,
			bodyStartLine: current.line + 1,
			body: current.bodyLines.join("\n"),
		});
		current = null;
	};

	for (let index = 0; index < lines.length; index++) {
		const line = lines[index];
		const lineNumber = index + 1;
		if (fence) {
			const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
			if (
				closing &&
				closing[1][0] === fence.char &&
				closing[1].length >= fence.length
			) {
				fence = null;
			}
		} else {
			const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
			if (
				opening &&
				!(opening[1][0] === "`" && opening[2].includes("`"))
			) {
				fence = { char: opening[1][0], length: opening[1].length };
			} else {
				const heading = /^##[ \t]+(.*?)[ \t]*$/.exec(line);
				if (heading) {
					flush();
					current = {
						heading: heading[1].trim(),
						line: lineNumber,
						bodyLines: [],
					};
					continue;
				}
			}
		}
		if (current) current.bodyLines.push(line);
	}
	flush();
	return entries;
}

type PendingImage = {
	rawSrc: string;
	alt: string;
	line: number;
};

/** 移除连续的 `*_open` + `*_close` 空节点（如只有图片的段落/链接/标题）。 */
function removeEmptyPairs(tokens: any[]): any[] {
	let changed = true;
	while (changed) {
		changed = false;
		for (let index = 0; index < tokens.length - 1; index++) {
			const open = tokens[index];
			if (!open.type.endsWith("_open")) continue;
			const base = open.type.slice(0, -"_open".length);
			if (tokens[index + 1].type === `${base}_close`) {
				tokens.splice(index, 2);
				changed = true;
				index = Math.max(-1, index - 2);
			}
		}
	}
	return tokens;
}

function isBreakToken(token: any): boolean {
	return token.type === "softbreak" || token.type === "hardbreak";
}

/** 渲染条目正文，抽取并移除图片节点，清理因移除图片而变空的段落。 */
function extractDiaryMarkdown(
	body: string,
	bodyStartLine: number,
): { html: string; images: PendingImage[] } {
	const env: Record<string, unknown> = {};
	const tokens = markdown.parse(body, env) as any[];
	const images: PendingImage[] = [];

	const cleanInlineChildren = (children: any[], paragraphLine: number): any[] => {
		const filtered: any[] = [];
		for (const child of children) {
			if (child.type === "image") {
				const src = child.attrGet ? child.attrGet("src") : null;
				images.push({
					rawSrc: String(src ?? "").trim(),
					alt: String(child.content ?? "").trim(),
					line: paragraphLine,
				});
				continue;
			}
			filtered.push(child);
		}
		const withoutEmpty = removeEmptyPairs(filtered);
		while (withoutEmpty.length > 0 && isBreakToken(withoutEmpty[0])) {
			withoutEmpty.shift();
		}
		while (
			withoutEmpty.length > 0 &&
			isBreakToken(withoutEmpty[withoutEmpty.length - 1])
		) {
			withoutEmpty.pop();
		}
		const collapsed: any[] = [];
		for (const child of withoutEmpty) {
			const previous = collapsed[collapsed.length - 1];
			if (isBreakToken(child) && previous && isBreakToken(previous)) continue;
			collapsed.push(child);
		}
		return collapsed;
	};

	const cleanedTokens: any[] = [];
	for (const token of tokens) {
		if (token.type === "inline" && Array.isArray(token.children)) {
			const paragraphLine = bodyStartLine + (token.map?.[0] ?? 0);
			const children = cleanInlineChildren(token.children, paragraphLine);
			const visible = children.some(
				(child: any) =>
					!isBreakToken(child) &&
					!(child.type === "text" && String(child.content ?? "").trim() === ""),
			);
			if (!visible) continue;
			token.children = children;
		}
		cleanedTokens.push(token);
	}

	const finalTokens = removeEmptyPairs(cleanedTokens);
	const rendered = markdown.renderer.render(finalTokens, markdown.options, env);
	const html = sanitizeHtml(rendered, {
		allowedTags: sanitizeHtml.defaults.allowedTags,
		allowedAttributes: {
			a: ["href", "title"],
			code: ["class"],
		},
	}).trim();

	return { html, images };
}

async function resolveDiaryImage(
	pending: PendingImage,
	shanghaiDate: string,
	publicDir: string,
	displayFile: string,
	entryLine: number,
	entryHeading: string,
	cache: Map<string, { width: number; height: number }>,
): Promise<DiaryImage> {
	const failLine = pending.line || entryLine;
	const context = `（条目第 ${entryLine} 行「${entryHeading}」）`;
	const fail = (detail: string): never => {
		throw new DiaryValidationError(
			displayFile,
			failLine,
			`${detail}${context}`,
		);
	};

	const raw = pending.rawSrc.trim();
	if (!raw) fail("图片地址为空");
	if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//")) {
		fail(`随记图片仅支持本地图片路径或短文件名：${raw}`);
	}

	let route = "";
	if (raw.startsWith("/")) {
		route = raw;
	} else if (!raw.includes("/") && !raw.includes("\\")) {
		route = `${DIARY_IMAGE_ROUTE}/${shanghaiDate}/${raw}`;
	} else {
		fail(`图片路径需以 / 开头，或仅写文件名（自动补全 ${DIARY_IMAGE_ROUTE}/${shanghaiDate}/）：${raw}`);
	}

	if (route.includes("\\") || route.includes("\0")) {
		fail(`图片路径包含非法字符：${route}`);
	}
	let decoded = "";
	try {
		decoded = decodeURIComponent(route.split(/[?#]/, 1)[0]);
	} catch {
		fail(`图片路径包含无效 URL 编码：${route}`);
	}
	if (decoded.split("/").includes("..")) {
		fail(`图片路径不能包含 .. 段：${route}`);
	}

	const publicRoot = path.resolve(publicDir);
	const absolute = path.resolve(publicRoot, decoded.replace(/^\/+/, ""));
	if (absolute !== publicRoot && !absolute.startsWith(publicRoot + path.sep)) {
		fail(`图片路径越出 public 目录：${route}`);
	}
	if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
		fail(`图片文件不存在：${route}`);
	}

	let size = cache.get(absolute);
	if (!size) {
		try {
			const metadata = await sharp(absolute).metadata();
			const oriented = metadata.autoOrient;
			const width = oriented?.width ?? metadata.width;
			const height = oriented?.height ?? metadata.height;
			if (!width || !height) throw new Error("缺少宽高信息");
			size = { width, height };
			cache.set(absolute, size);
		} catch (error) {
			fail(
				`图片不是有效图片或无法读取宽高：${route}（${error instanceof Error ? error.message : String(error)}）`,
			);
		}
	}

	return {
		src: route,
		alt: pending.alt,
		width: size!.width,
		height: size!.height,
	};
}

/** 扫描 `src/content/diary/<YYYY>.md`，解析并校验全部随记；输出按时间倒序、id 按升序稳定编号。 */
export async function loadDiaryEntries(
	options: LoadDiaryOptions = {},
): Promise<DiaryEntry[]> {
	const rootDir = path.resolve(options.rootDir ?? process.cwd());
	const diaryDir = path.resolve(
		options.diaryDir ?? path.join(rootDir, "src", "content", "diary"),
	);
	const publicDir = path.resolve(
		options.publicDir ?? path.join(rootDir, "public"),
	);
	const displayPath = (file: string): string => {
		const relative = path.relative(rootDir, file);
		const shown =
			relative && !relative.startsWith("..") && !path.isAbsolute(relative)
				? relative
				: file;
		return shown.split(path.sep).join("/");
	};

	if (!fs.existsSync(diaryDir) || !fs.statSync(diaryDir).isDirectory()) {
		throw new DiaryValidationError(
			displayPath(diaryDir),
			1,
			"随记目录不存在或不是目录",
		);
	}

	const files = fs
		.readdirSync(diaryDir, { withFileTypes: true })
		.filter(
			(entry) =>
				entry.isFile() &&
				!entry.name.startsWith(".") &&
				DIARY_FILE_PATTERN.test(entry.name),
		)
		.map((entry) => entry.name)
		.sort()
		.map((name) => path.join(diaryDir, name));

	if (files.length === 0) {
		throw new DiaryValidationError(
			displayPath(diaryDir),
			1,
			"没有找到 YYYY.md 随记文件",
		);
	}

	const collected: Array<Omit<DiaryEntry, "id">> = [];
	const seenTimestamps = new Map<
		number,
		{ file: string; line: number; heading: string }
	>();
	const imageSizeCache = new Map<string, { width: number; height: number }>();

	for (const file of files) {
		const displayFile = displayPath(file);
		const source = fs.readFileSync(file, "utf8");
		const rawEntries = splitDiarySource(source);
		if (rawEntries.length === 0) {
			throw new DiaryValidationError(
				displayFile,
				1,
				"文件中没有任何 `## YYYY-MM-DD HH:mm` 随记条目",
			);
		}

		for (const raw of rawEntries) {
			let parsedDate: ParsedDiaryDate;
			try {
				parsedDate = parseDiaryDateValue(raw.heading);
			} catch (error) {
				throw new DiaryValidationError(
					displayFile,
					raw.line,
					`日期标题「${raw.heading}」非法：${error instanceof Error ? error.message : String(error)}`,
				);
			}

			const duplicate = seenTimestamps.get(parsedDate.timestamp);
			if (duplicate) {
				throw new DiaryValidationError(
					displayFile,
					raw.line,
					`重复时间戳「${raw.heading}」与 ${duplicate.file}:${duplicate.line}「${duplicate.heading}」相同（${new Date(parsedDate.timestamp).toISOString()}）`,
				);
			}
			seenTimestamps.set(parsedDate.timestamp, {
				file: displayFile,
				line: raw.line,
				heading: raw.heading,
			});

			const rendered = extractDiaryMarkdown(raw.body, raw.bodyStartLine);
			const images: DiaryImage[] = [];
			for (const pending of rendered.images) {
				images.push(
					await resolveDiaryImage(
						pending,
						parsedDate.shanghaiDate,
						publicDir,
						displayFile,
						raw.line,
						raw.heading,
						imageSizeCache,
					),
				);
			}

			const textContent = rendered.html
				.replace(/<[^>]*>/g, "")
				.replace(/&(?:nbsp|#160|#xa0);/gi, " ")
				.trim();
			if (!textContent && images.length === 0) {
				throw new DiaryValidationError(
					displayFile,
					raw.line,
					`条目「${raw.heading}」既无有效正文也无图片`,
				);
			}

			collected.push({
				date: parsedDate.iso,
				timestamp: parsedDate.timestamp,
				contentHtml: rendered.html,
				images,
				file: displayFile,
				line: raw.line,
			});
		}
	}

	collected.sort((a, b) => a.timestamp - b.timestamp);
	return collected
		.map((entry, index) => ({ ...entry, id: index + 1 }))
		.reverse();
}
