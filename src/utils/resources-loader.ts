import fs from "node:fs";
import path from "node:path";

export type ResourceCategory = "course" | "book" | "article";

export interface ResourceLink {
	label: string;
	url: string;
}

export interface ResourceItem {
	id: string;
	category: ResourceCategory;
	title: string;
	author?: string;
	tags: string[];
	links: ResourceLink[];
	note: string;
}

export interface LoadResourcesOptions {
	rootDir?: string;
}

export interface LoadedLearningResources {
	items: ResourceItem[];
	counts: Record<ResourceCategory, number>;
	tags: string[];
}

export class ResourceValidationError extends Error {
	file: string;
	line: number;
	detail: string;

	constructor(file: string, line: number, detail: string) {
		super(`${file}:${line} ${detail}`);
		this.name = "ResourceValidationError";
		this.file = file;
		this.line = line;
		this.detail = detail;
	}
}

const RESOURCES_RELATIVE_PATH = "src/content/resources/resources.md";

const CATEGORY_ALIASES: Record<string, ResourceCategory> = {
	网络课程: "course",
	课程: "course",
	course: "course",
	courses: "course",
	电子书籍: "book",
	电子书: "book",
	书籍: "book",
	book: "book",
	books: "book",
	博客与文章: "article",
	文章: "article",
	博客: "article",
	article: "article",
	articles: "article",
};

const CATEGORY_ORDER: ResourceCategory[] = ["course", "book", "article"];

type RawItem = {
	category: ResourceCategory;
	title: string;
	line: number;
	author?: string;
	tags: string[];
	links: ResourceLink[];
	note?: string;
	noteLine?: number;
	seenFields: Set<string>;
};

function slugifyTitle(title: string): string {
	return title
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, "-")
		.replace(/^-+|-+$/g, "");
}

/** 将 HTML 注释替换为等量换行，保持行号与后续解析不受注释内容影响。 */
function stripHtmlComments(source: string, displayFile: string): string[] {
	const withoutComments = source.replace(/<!--[\s\S]*?-->/g, (match) =>
		match.replace(/[^\n]/g, ""),
	);
	const lines = withoutComments.split("\n");
	const unclosed = lines.findIndex((line) => line.includes("<!--"));
	if (unclosed !== -1) {
		throw new ResourceValidationError(
			displayFile,
			unclosed + 1,
			"HTML 注释未闭合（缺少 -->）",
		);
	}
	return lines;
}

function parseLink(
	rawLabel: string,
	rawUrl: string,
	displayFile: string,
	line: number,
	context: string,
): ResourceLink {
	const label = rawLabel.trim();
	const url = rawUrl.trim();
	if (!label) {
		throw new ResourceValidationError(
			displayFile,
			line,
			`${context}链接名称不能为空`,
		);
	}
	if (!url) {
		throw new ResourceValidationError(
			displayFile,
			line,
			`${context}链接地址不能为空`,
		);
	}
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		throw new ResourceValidationError(
			displayFile,
			line,
			`${context}链接地址不是有效的 URL（仅支持 http/https 绝对地址）：${url}`,
		);
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		throw new ResourceValidationError(
			displayFile,
			line,
			`${context}链接仅支持 http/https 协议，收到「${parsed.protocol}」：${url}`,
		);
	}
	return { label, url };
}

const LINK_INLINE_PATTERN = /^\[([^\]]+)\]\((.+)\)$/;

/**
 * 读取并校验 `src/content/resources/resources.md`。
 * 空分类合法（对应 counts 为 0）；任何格式/协议/重复问题抛 ResourceValidationError。
 */
export async function loadLearningResources(
	options: LoadResourcesOptions = {},
): Promise<LoadedLearningResources> {
	const rootDir = path.resolve(options.rootDir ?? process.cwd());
	const absoluteFile = path.resolve(rootDir, RESOURCES_RELATIVE_PATH);
	const relative = path.relative(rootDir, absoluteFile);
	const displayFile = (
		relative && !relative.startsWith("..") && !path.isAbsolute(relative)
			? relative
			: absoluteFile
	)
		.split(path.sep)
		.join("/");

	if (!fs.existsSync(absoluteFile) || !fs.statSync(absoluteFile).isFile()) {
		throw new ResourceValidationError(displayFile, 1, "资源数据文件不存在");
	}

	const rawSource = fs.readFileSync(absoluteFile, "utf8");
	const source = rawSource.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
	const lines = stripHtmlComments(source, displayFile);

	const items: ResourceItem[] = [];
	const counts: Record<ResourceCategory, number> = {
		course: 0,
		book: 0,
		article: 0,
	};
	const seenTitles = new Map<ResourceCategory, Map<string, number>>();
	const seenUrls = new Map<ResourceCategory, Map<string, { line: number; title: string }>>();
	const usedIds = new Map<string, number>();
	const allTags: string[] = [];
	const seenTagSet = new Set<string>();

	let currentCategory: ResourceCategory | null = null;
	let currentItem: RawItem | null = null;
	let inLinksList = false;
	let fence: { char: string; length: number } | null = null;
	let categoryCount = 0;

	const addLink = (
		item: RawItem,
		link: ResourceLink,
		line: number,
	): void => {
		const urls = seenUrls.get(item.category) ?? new Map();
		seenUrls.set(item.category, urls);
		const existing = urls.get(link.url);
		if (existing) {
			throw new ResourceValidationError(
				displayFile,
				line,
				`重复链接 ${link.url}（分类「${item.category}」内已用于第 ${existing.line} 行「${existing.title}」）`,
			);
		}
		urls.set(link.url, { line, title: item.title });
		item.links.push(link);
	};

	const flushItem = (): void => {
		if (!currentItem) return;
		const item = currentItem;
		currentItem = null;
		inLinksList = false;

		if (!item.title) {
			throw new ResourceValidationError(
				displayFile,
				item.line,
				"资源条目标题不能为空",
			);
		}
		if (item.links.length === 0) {
			throw new ResourceValidationError(
				displayFile,
				item.line,
				`条目「${item.title}」缺少有效链接，至少需要 1 个 http/https 链接`,
			);
		}
		const note = (item.note ?? "").trim();
		if (!note) {
			throw new ResourceValidationError(
				displayFile,
				item.noteLine ?? item.line,
				`条目「${item.title}」的 note 推荐语不能为空`,
			);
		}

		const slug = slugifyTitle(item.title) || `item-${counts[item.category] + 1}`;
		let id = `${item.category}-${slug}`;
		const existingIdCount = usedIds.get(id) ?? 0;
		if (existingIdCount > 0) {
			usedIds.set(id, existingIdCount + 1);
			id = `${id}-${existingIdCount + 1}`;
		} else {
			usedIds.set(id, 1);
		}

		for (const tag of item.tags) {
			if (!seenTagSet.has(tag)) {
				seenTagSet.add(tag);
				allTags.push(tag);
			}
		}

		const resource: ResourceItem = {
			id,
			category: item.category,
			title: item.title,
			tags: [...item.tags],
			links: [...item.links],
			note,
		};
		if (item.author) resource.author = item.author;
		items.push(resource);
		counts[item.category] += 1;
	};

	for (let index = 0; index < lines.length; index++) {
		const line = lines[index];
		const lineNumber = index + 1;

		if (fence) {
			const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
			if (closing && closing[1][0] === fence.char && closing[1].length >= fence.length) {
				fence = null;
			}
			continue;
		}
		const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
		if (opening && !(opening[1][0] === "`" && opening[2].includes("`"))) {
			fence = { char: opening[1][0], length: opening[1].length };
			continue;
		}

		const trimmed = line.trim();
		if (!trimmed) continue;

		const heading = /^(#{1,6})[ \t]+(.*?)[ \t]*$/.exec(line);
		if (heading) {
			const depth = heading[1].length;
			const text = heading[2].trim();
			if (depth === 1) {
				if (currentItem || currentCategory) {
					throw new ResourceValidationError(
						displayFile,
						lineNumber,
						`一级标题「${text}」只能出现在文件开头`,
					);
				}
				continue;
			}
			if (depth === 2) {
				flushItem();
				const mapped = CATEGORY_ALIASES[text.toLowerCase()];
				if (!mapped) {
					throw new ResourceValidationError(
						displayFile,
						lineNumber,
						`未知的资源分类「${text}」，仅支持：网络课程 / 电子书籍 / 博客与文章`,
					);
				}
				currentCategory = mapped;
				categoryCount += 1;
				continue;
			}
			if (depth === 3) {
				flushItem();
				if (!currentCategory) {
					throw new ResourceValidationError(
						displayFile,
						lineNumber,
						`资源条目「${text}」必须写在 ## 分类标题之下`,
					);
				}
				if (!text) {
					throw new ResourceValidationError(
						displayFile,
						lineNumber,
						"资源条目标题不能为空",
					);
				}
				const titles = seenTitles.get(currentCategory) ?? new Map<string, number>();
				seenTitles.set(currentCategory, titles);
				const duplicateLine = titles.get(text);
				if (duplicateLine !== undefined) {
					throw new ResourceValidationError(
						displayFile,
						lineNumber,
						`分类「${currentCategory}」内重复标题「${text}」（首次出现在第 ${duplicateLine} 行）`,
					);
				}
				titles.set(text, lineNumber);
				currentItem = {
					category: currentCategory,
					title: text,
					line: lineNumber,
					tags: [],
					links: [],
					seenFields: new Set<string>(),
				};
				inLinksList = false;
				continue;
			}
			throw new ResourceValidationError(
				displayFile,
				lineNumber,
				`不支持的标题级别 H${depth}，请用 ## 分类与 ### 条目`,
			);
		}

		if (!currentItem) {
			if (currentCategory) {
				throw new ResourceValidationError(
					displayFile,
					lineNumber,
					`分类「${currentCategory}」下的内容必须写在 ### 条目中：${trimmed}`,
				);
			}
			throw new ResourceValidationError(
				displayFile,
				lineNumber,
				`内容必须写在 ## 资源分类之下：${trimmed}`,
			);
		}

		const item = currentItem;
		const context = `条目「${item.title}」`;

		// `- links:` 下的缩进链接行
		const nestedLink = /^[ \t]+-[ \t]+\[([^\]]+)\]\((.+)\)[ \t]*$/.exec(line);
		if (nestedLink) {
			if (!inLinksList) {
				throw new ResourceValidationError(
					displayFile,
					lineNumber,
					`${context}的链接列表必须紧跟在 - links: 之后`,
				);
			}
			addLink(
				item,
				parseLink(nestedLink[1], nestedLink[2], displayFile, lineNumber, context),
				lineNumber,
			);
			continue;
		}
		if (inLinksList && /^[ \t]+-[ \t]+/.test(line)) {
			throw new ResourceValidationError(
				displayFile,
				lineNumber,
				`${context}的链接格式应为 - [名称](http(s)://地址)：${trimmed}`,
			);
		}

		const field = /^-[ \t]+([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(line);
		if (!field) {
			throw new ResourceValidationError(
				displayFile,
				lineNumber,
				`${context}无法解析的行（应为 - 字段: 值 或链接列表）：${trimmed}`,
			);
		}
		const key = field[1].toLowerCase();
		const value = field[2].trim();

		if (key === "links" || key === "link") {
			inLinksList = false;
			if (!value) {
				if (key === "link") {
					throw new ResourceValidationError(
						displayFile,
						lineNumber,
						`${context}的 - link: 需要直接写 [名称](http(s)://地址)`,
					);
				}
				inLinksList = true;
				continue;
			}
			const inline = LINK_INLINE_PATTERN.exec(value);
			if (!inline) {
				throw new ResourceValidationError(
					displayFile,
					lineNumber,
					`${context}的链接格式应为 [名称](http(s)://地址)，或使用 - links: 后接缩进列表：${value}`,
				);
			}
			addLink(
				item,
				parseLink(inline[1], inline[2], displayFile, lineNumber, context),
				lineNumber,
			);
			continue;
		}

		inLinksList = false;
		if (key === "author") {
			if (item.seenFields.has("author")) {
				throw new ResourceValidationError(displayFile, lineNumber, `${context}重复的 author 字段`);
			}
			item.seenFields.add("author");
			if (!value) {
				throw new ResourceValidationError(
					displayFile,
					lineNumber,
					`${context}的 author 不能为空（不需要可删除该行）`,
				);
			}
			item.author = value;
			continue;
		}
		if (key === "tags") {
			if (item.seenFields.has("tags")) {
				throw new ResourceValidationError(displayFile, lineNumber, `${context}重复的 tags 字段`);
			}
			item.seenFields.add("tags");
			const tags: string[] = [];
			for (const part of value.split(/[,，]/)) {
				const tag = part.trim();
				if (tag && !tags.includes(tag)) tags.push(tag);
			}
			item.tags = tags;
			continue;
		}
		if (key === "note") {
			if (item.seenFields.has("note")) {
				throw new ResourceValidationError(displayFile, lineNumber, `${context}重复的 note 字段`);
			}
			item.seenFields.add("note");
			item.note = value;
			item.noteLine = lineNumber;
			continue;
		}
		throw new ResourceValidationError(
			displayFile,
			lineNumber,
			`${context}包含未知字段「${field[1]}」，仅支持 author / tags / links / note`,
		);
	}

	if (fence) {
		throw new ResourceValidationError(displayFile, lines.length, "代码块围栏未闭合");
	}
	flushItem();

	if (categoryCount === 0) {
		throw new ResourceValidationError(
			displayFile,
			1,
			"未找到任何 ## 资源分类（网络课程 / 电子书籍 / 博客与文章）",
		);
	}

	return { items, counts, tags: allTags };
}

export { CATEGORY_ORDER };
