import fs from "node:fs";
import path from "node:path";
import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";

const EXCERPTS_DIR = path.join("src", "content", "excerpts");

const markdown = new MarkdownIt({
	html: false,
	breaks: true,
	linkify: false,
	typographer: false,
});

const sanitizeOptions: sanitizeHtml.IOptions = {
	allowedTags: sanitizeHtml.defaults.allowedTags,
	allowedAttributes: {
		a: ["href", "title"],
		code: ["class"],
	},
};

export interface ExcerptItem {
	/** 稳定且唯一的条目 ID，格式为 `<书名 slug>-<该书内序号>`（如 `活着-1`） */
	id: string;
	/** 合并全部文件后的全局 1-based 序号 */
	index: number;
	/** 书名（已去掉作者部分） */
	book: string;
	/** 作者，可省略 */
	author?: string;
	/** 纯文本摘录，供一键复制使用；段落之间以空行分隔 */
	quoteText: string;
	/** 经 markdown-it（html:false, breaks:true）+ sanitize-html 清理后的内部 HTML，不含外层 `<blockquote>` */
	quoteHtml: string;
	/** 引用块下方紧跟的 `- 备注` 行（可选） */
	note?: string;
	/** 相对项目根目录、使用 `/` 分隔的源文件路径 */
	sourceFile: string;
}

export interface ExcerptBook {
	title: string;
	author?: string;
	count: number;
}

export interface ReadingExcerptsResult {
	items: ExcerptItem[];
	books: ExcerptBook[];
	total: number;
}

export interface LoadExcerptsOptions {
	/** 项目根目录，默认 `process.cwd()` */
	rootDir?: string;
}

export class ExcerptValidationError extends Error {
	file: string;
	line: number;
	detail: string;

	constructor(file: string, line: number, detail: string) {
		super(`${file}:${line} ${detail}`);
		this.name = "ExcerptValidationError";
		this.file = file;
		this.line = line;
		this.detail = detail;
	}
}

type RawQuote = {
	lines: string[];
	line: number;
	note?: string;
};

type RawBook = {
	title: string;
	author?: string;
	line: number;
	quotes: RawQuote[];
};

/** 拆分 `## 书名 · 作者`；支持 `·`、`-`、`—`、`/`，两侧任一为空时整段视为书名。 */
function splitBookHeading(raw: string): { title: string; author?: string } {
	const value = raw.trim();
	if (!value) return { title: "" };
	const spaced = /^(.*?)\s+(?:·|•|—+|–+|\/|-)\s+(.+)$/.exec(value);
	if (spaced) {
		const title = spaced[1].trim();
		const author = spaced[2].trim();
		if (title && author) return { title, author };
	}
	const compact = /^(.*?)\s*(?:·|•|—+|–+|\/)\s*(.+)$/.exec(value);
	if (compact) {
		const title = compact[1].trim();
		const author = compact[2].trim();
		if (title && author) return { title, author };
	}
	return { title: value };
}

function slugifyBook(title: string): string {
	const slug = title
		.toLowerCase()
		.replace(/['"’]/g, "")
		.replace(/[^\p{L}\p{N}]+/gu, "-")
		.replace(/^-+|-+$/g, "");
	return slug || "book";
}

/** 从 markdown-it token 中提取纯文本，保持段落空行与换行语义。 */
function extractPlainText(tokens: any[]): string {
	let out = "";
	for (const token of tokens) {
		if (token.type === "inline" && Array.isArray(token.children)) {
			for (const child of token.children) {
				switch (child.type) {
					case "text":
					case "code_inline":
						out += child.content;
						break;
					case "softbreak":
					case "hardbreak":
						out += "\n";
						break;
					case "image":
						out += child.content ?? "";
						break;
					default:
						break;
				}
			}
		} else if (
			token.type === "paragraph_close" ||
			token.type === "heading_close" ||
			token.type === "blockquote_close"
		) {
			out += "\n\n";
		} else if (token.type === "code_block" || token.type === "fence") {
			out += token.content;
		} else if (token.type === "hr") {
			out += "\n\n";
		}
	}
	return out
		.replace(/[ \t]+\n/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

function renderQuote(rawLines: string[]): { quoteText: string; quoteHtml: string } {
	const source = rawLines.join("\n");
	const env: Record<string, unknown> = {};
	const tokens = markdown.parse(source, env);
	const quoteText = extractPlainText(tokens);
	const rendered = markdown.renderer.render(tokens, markdown.options, env);
	const quoteHtml = sanitizeHtml(rendered, sanitizeOptions).trim();
	return { quoteText, quoteHtml };
}

/** 解析单个摘录文件的源码为按顺序排列的书籍段落。 */
function parseExcerptsSource(source: string, displayFile: string): RawBook[] {
	const normalized = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
	const lines = normalized.split("\n");
	const books: RawBook[] = [];
	let book: RawBook | null = null;
	let quote: RawQuote | null = null;
	let fence: { char: string; length: number } | null = null;
	let inComment = false;

	const finishQuote = (): RawQuote | null => {
		if (!quote) return null;
		if (!quote.lines.some((line) => line.trim() !== "")) {
			throw new ExcerptValidationError(
				displayFile,
				quote.line,
				"引用块为空：只有 `>` 没有正文",
			);
		}
		const closed = quote;
		book!.quotes.push(closed);
		quote = null;
		return closed;
	};

	const closeBook = () => {
		if (!book) return;
		if (book.quotes.length === 0) {
			throw new ExcerptValidationError(
				displayFile,
				book.line,
				`书名「${book.title}」下没有任何摘录`,
			);
		}
		books.push(book);
		book = null;
	};

	for (let index = 0; index < lines.length; index++) {
		const line = lines[index];
		const lineNumber = index + 1;

		let ignored = false;
		if (fence) {
			ignored = true;
			const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
			if (
				closing &&
				closing[1][0] === fence.char &&
				closing[1].length >= fence.length
			) {
				fence = null;
			}
		} else if (inComment) {
			ignored = true;
			if (line.includes("-->")) inComment = false;
		} else if (line.trimStart().startsWith("<!--")) {
			ignored = true;
			const start = line.indexOf("<!--") + 4;
			if (line.indexOf("-->", start) === -1) inComment = true;
		} else {
			const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
			if (opening && !(opening[1][0] === "`" && opening[2].includes("`"))) {
				fence = { char: opening[1][0], length: opening[1].length };
				ignored = true;
			}
		}

		if (ignored) {
			finishQuote();
			continue;
		}

		const quoteMatch = /^ {0,3}>[ \t]?(.*)$/.exec(line);
		if (quoteMatch) {
			if (!book) {
				throw new ExcerptValidationError(
					displayFile,
					lineNumber,
					"引用块出现在任何 `## 书名` 标题之前",
				);
			}
			if (!quote) quote = { lines: [], line: lineNumber };
			quote.lines.push(quoteMatch[1].replace(/[ \t]+$/, ""));
			continue;
		}

		const closedQuote = finishQuote();

		const noteMatch = /^[ \t]*-[ \t]+(.+?)[ \t]*$/.exec(line);
		if (closedQuote && noteMatch) {
			closedQuote.note = noteMatch[1].trim();
			continue;
		}

		const headingMatch = /^##(?:[ \t]+(.*))?[ \t]*$/.exec(line);
		if (headingMatch) {
			closeBook();
			const rawTitle = (headingMatch[1] ?? "").trim();
			if (!rawTitle) {
				throw new ExcerptValidationError(
					displayFile,
					lineNumber,
					"`## ` 书名不能为空",
				);
			}
			const { title, author } = splitBookHeading(rawTitle);
			book = { title, author, line: lineNumber, quotes: [] };
		}
	}

	finishQuote();
	closeBook();
	return books;
}

/** 读取 `src/content/excerpts/*.md` 并解析为摘录条目与书籍聚合。 */
export async function loadReadingExcerpts(
	options: LoadExcerptsOptions = {},
): Promise<ReadingExcerptsResult> {
	const rootDir = path.resolve(options.rootDir ?? process.cwd());
	const excerptsDir = path.join(rootDir, EXCERPTS_DIR);

	let entries: fs.Dirent[];
	try {
		entries = await fs.promises.readdir(excerptsDir, { withFileTypes: true });
	} catch (error) {
		const code = (error as NodeJS.ErrnoException)?.code;
		if (code === "ENOENT" || code === "ENOTDIR") {
			return { items: [], books: [], total: 0 };
		}
		throw error;
	}

	const files = entries
		.filter(
			(entry) =>
				entry.isFile() && !entry.name.startsWith(".") && entry.name.endsWith(".md"),
		)
		.map((entry) => entry.name)
		.sort();

	const items: ExcerptItem[] = [];
	const books: ExcerptBook[] = [];
	const bookIndex = new Map<string, ExcerptBook>();
	const counters = new Map<string, number>();
	const usedIds = new Set<string>();

	for (const name of files) {
		const absolute = path.join(excerptsDir, name);
		const sourceFile = path
			.relative(rootDir, absolute)
			.split(path.sep)
			.join("/");
		const rawBooks = parseExcerptsSource(
			await fs.promises.readFile(absolute, "utf8"),
			sourceFile,
		);

		for (const rawBook of rawBooks) {
			const key = `${rawBook.title}\u0000${rawBook.author ?? ""}`;
			let bookEntry = bookIndex.get(key);
			if (!bookEntry) {
				bookEntry = {
					title: rawBook.title,
					...(rawBook.author ? { author: rawBook.author } : {}),
					count: 0,
				};
				bookIndex.set(key, bookEntry);
				books.push(bookEntry);
			}
			const slug = slugifyBook(rawBook.title);
			for (const rawQuote of rawBook.quotes) {
				const ordinal = (counters.get(key) ?? 0) + 1;
				counters.set(key, ordinal);
				let id = `${slug}-${ordinal}`;
				let suffix = 2;
				while (usedIds.has(id)) id = `${slug}-${ordinal}-${suffix++}`;
				usedIds.add(id);

				const { quoteText, quoteHtml } = renderQuote(rawQuote.lines);
				const index = items.length + 1;
				const item: ExcerptItem = {
					id,
					index,
					book: rawBook.title,
					...(rawBook.author ? { author: rawBook.author } : {}),
					quoteText,
					quoteHtml,
					...(rawQuote.note ? { note: rawQuote.note } : {}),
					sourceFile,
				};
				items.push(item);
				bookEntry.count += 1;
			}
		}
	}

	return { items, books, total: items.length };
}
