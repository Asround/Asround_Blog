import type { DiaryEntry } from "./diary-loader";
import type { ExcerptItem } from "./excerpts-loader";
import type { ResourceCategory, ResourceItem } from "./resources-loader";

const SINGLE_QUOTE_RE = /['‘’ʼ＇]/g;
const DOUBLE_QUOTE_RE = /["“”＂]/g;
const SINGLE_QUOTE_CHAR_RE = /^['‘’ʼ＇]$/;
const DOUBLE_QUOTE_CHAR_RE = /^["“”＂]$/;
const SINGLE_QUOTE_CLASS = "['‘’ʼ＇]";
const DOUBLE_QUOTE_CLASS = '["“”＂]';

export type SearchEntryKind = "post" | "excerpt" | "resource" | "diary";

export interface SearchArticle {
	kind?: SearchEntryKind;
	id: string;
	url: string;
	paths: string[];
	title?: string;
	description?: string;
	category?: string;
	categoryRaw?: string;
	meta?: string;
	tags?: string[];
	date?: string;
	excerpt?: string;
	searchText?: string;
}

export interface SearchIndexItem extends SearchArticle {
	kind: SearchEntryKind;
	title: string;
	description: string;
	category: string;
	categoryRaw: string;
	meta: string;
	tags: string[];
	date: string;
	excerpt: string;
	searchText: string;
}

export type SearchResultItem = {
	url: string;
	title: string;
	excerpt: string;
	category?: string;
	tags?: string[];
	date?: string;
	rawText?: string;
};

/** Pages represented by item-level entries in /search-index.json instead of whole-page Pagefind cards. */
export const STRUCTURED_COLLECTION_PATHS = new Set([
	"/excerpts",
	"/resources",
	"/diary",
]);

/** Strip Markdown/HTML/LaTeX noise while keeping a readable plain-text search body. */
export function cleanSearchText(body: string): string {
	return body
		.replace(/```[\s\S]*?```/g, " ")
		.replace(/~~~[\s\S]*?~~~/g, " ")
		.replace(/^[ \t]*::[a-zA-Z0-9_-]+[^\r\n]*/gm, " ")
		.replace(/\$\$[\s\S]*?\$\$/g, " ")
		.replace(/\$(?:\\.|[^$\n\\])+\$/g, " ")
		.replace(/\\(?:begin|end)\{[^}]*\}/g, " ")
		.replace(/\\[a-zA-Z]+/g, " ")
		.replace(/`[^`]*`/g, " ")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/<[^>]+>/g, " ")
		.replace(/&(?:nbsp|amp|lt|gt|quot|#39);/gi, " ")
		.replace(/^[ \t]*-{3,}[ \t]*$/gm, " ")
		.replace(/^[ \t]*-[ \t]+/gm, " ")
		.replace(/[#>*_`~|{}^\\]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

/** Convert sanitized HTML fragments (e.g. diary entries) to readable plain text without DOM dependencies. */
export function stripHtmlPlainText(html: string): string {
	return html
		.replace(/<br\s*\/?>/gi, " ")
		.replace(/<\/(?:p|div|li|blockquote|h[1-6])>/gi, " ")
		.replace(/<[^>]+>/g, " ")
		.replace(/&nbsp;/gi, " ")
		.replace(/&amp;/gi, "&")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&quot;/gi, '"')
		.replace(/&#(?:39|x27);/gi, "'")
		.replace(/&#(\d+);/g, (_, code) => {
			const n = Number(code);
			return Number.isFinite(n) ? String.fromCodePoint(n) : " ";
		})
		.replace(/\s+/g, " ")
		.trim();
}

/** Normalize zero-width spaces and curly/straight quotes for consistent matching. */
export function normalizeSearchText(value: string): string {
	return value
		.replace(/\u200b/g, "")
		.replace(SINGLE_QUOTE_RE, "'")
		.replace(DOUBLE_QUOTE_RE, '"');
}

function pathname(value: string): string {
	const path = new URL(value, "https://search.local").pathname;
	try {
		return decodeURIComponent(path).replace(/\/+$/, "") || "/";
	} catch {
		return path.replace(/\/+$/, "") || "/";
	}
}

function normalizedHash(value: string): string {
	const raw = new URL(value, "https://search.local").hash;
	if (!raw) return "";
	try {
		return decodeURIComponent(raw);
	} catch {
		return raw;
	}
}

export function isStructuredCollectionPath(url: string): boolean {
	return STRUCTURED_COLLECTION_PATHS.has(pathname(url));
}

/** Deduplication key: ignores trailing slash differences while preserving #hash anchors. */
export function canonicalSearchKey(url: string): string {
	return `${pathname(url)}${normalizedHash(url)}`;
}

export function findSearchArticle(
	url: string,
	articles: SearchArticle[],
): SearchArticle | undefined {
	const path = pathname(url);
	const hash = normalizedHash(url);
	return articles.find((article) => {
		if (hash) {
			return article.paths.some(
				(candidate) => canonicalSearchKey(candidate) === `${path}${hash}`,
			);
		}
		if (article.kind && article.kind !== "post") return false;
		return article.paths.some((candidate) => pathname(candidate) === path);
	});
}

export function escapeSearchHtml(value: string): string {
	return value.replace(
		/[&<>"']/g,
		(ch) =>
			({
				"&": "&amp;",
				"<": "&lt;",
				">": "&gt;",
				'"': "&quot;",
				"'": "&#39;",
			})[ch]!,
	);
}

export function searchTerms(keyword: string): string[] {
	const terms: string[] = keyword.trim().match(/"[^"]+"|\S+/g) ?? [];
	return terms
		.map((term) =>
			term.length >= 2 && term.startsWith('"') && term.endsWith('"')
				? term.slice(1, -1)
				: term,
		)
		.filter(Boolean);
}

export function matchesSearchText(
	text: string,
	keyword: string,
	matchCase = false,
): boolean {
	const terms = searchTerms(keyword);
	if (!terms.length) return true;
	const normalized = normalizeSearchText(text);
	const haystack = matchCase ? normalized : normalized.toLocaleLowerCase();
	return terms.every((term) => {
		const needle = normalizeSearchText(term);
		return haystack.includes(matchCase ? needle : needle.toLocaleLowerCase());
	});
}

function termToRegexSource(term: string): string {
	let source = "";
	for (const ch of term) {
		if (SINGLE_QUOTE_CHAR_RE.test(ch)) {
			source += SINGLE_QUOTE_CLASS;
		} else if (DOUBLE_QUOTE_CHAR_RE.test(ch)) {
			source += DOUBLE_QUOTE_CLASS;
		} else {
			source += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		}
	}
	return source;
}

export function searchPattern(
	keyword: string,
	matchCase: boolean,
): RegExp | undefined {
	const terms = [...new Set(searchTerms(keyword))].sort(
		(a, b) => b.length - a.length,
	);
	if (!terms.length) return undefined;
	return new RegExp(
		terms.map(termToRegexSource).join("|"),
		matchCase ? "gu" : "giu",
	);
}

export function searchResultUrl(
	value: string,
	keyword: string,
	matchCase = false,
): string {
	if (!keyword.trim()) return value;
	const target = new URL(value, "https://search.local");
	target.searchParams.set("highlight", keyword.trim().slice(0, 300));
	if (matchCase) target.searchParams.set("highlightCase", "1");
	else target.searchParams.delete("highlightCase");
	return /^https?:/i.test(value)
		? target.href
		: target.pathname + target.search + target.hash;
}

/** Escape every segment before introducing <mark> elements; queries are literal text. */
export function highlightSearchText(
	text: string,
	keyword: string,
	matchCase = false,
): string {
	const pattern = searchPattern(keyword, matchCase);
	if (!pattern) return escapeSearchHtml(text);
	let html = "";
	let offset = 0;
	for (const match of text.matchAll(pattern)) {
		const index = match.index!;
		html += escapeSearchHtml(text.slice(offset, index));
		html += `<mark class="search-match">${escapeSearchHtml(match[0])}</mark>`;
		offset = index + match[0].length;
	}
	return html + escapeSearchHtml(text.slice(offset));
}

export function matchingSearchExcerpt(
	text: string,
	keyword: string,
	matchCase = false,
): string {
	const clean = text.replace(/\u200b/g, "").replace(/\s+/g, " ").trim();
	const pattern = searchPattern(keyword, matchCase);
	const match = pattern?.exec(clean);
	if (!match) return "";
	let start = Math.max(0, match.index - 34);
	// Avoid slicing mid-ASCII-word when trimming the left edge.
	if (start > 0 && /[A-Za-z0-9]/.test(clean[start - 1]) && /[A-Za-z0-9]/.test(clean[start])) {
		const nextSpace = clean.indexOf(" ", start);
		if (nextSpace !== -1 && nextSpace < match.index && nextSpace - start <= 12) {
			start = nextSpace + 1;
		}
	}
	const end = Math.min(clean.length, match.index + match[0].length + 96);
	return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
}

export function buildExcerptSearchItems(
	items: ExcerptItem[],
	categoryLabel: string,
): SearchIndexItem[] {
	return items.map((item) => {
		const anchorId = `excerpt-${item.id}`;
		const url = `/excerpts/#${anchorId}`;
		const quoteSingleLine = item.quoteText.replace(/\s+/g, " ").trim();
		const title = item.author
			? `《${item.book}》 · ${item.author}`
			: `《${item.book}》`;
		const searchText = [quoteSingleLine, item.note].filter(Boolean).join(" · ");

		return {
			kind: "excerpt",
			id: anchorId,
			url,
			paths: [url],
			title,
			description: item.note || "",
			category: categoryLabel,
			categoryRaw: "excerpts",
			meta: item.note || "",
			tags: [],
			date: "",
			excerpt: quoteSingleLine.slice(0, 400),
			searchText,
		};
	});
}

export function buildResourceSearchItems(
	items: ResourceItem[],
	categoryLabel: string,
	subCategoryLabels: Record<ResourceCategory, string>,
): SearchIndexItem[] {
	return items.map((item) => {
		const anchorId = `resource-${item.id}`;
		const url = `/resources/#${anchorId}`;
		const subCategory = subCategoryLabels[item.category] || item.category;
		const meta = [subCategory, item.author].filter(Boolean).join(" · ");
		const linkLabels = item.links.map((link) => link.label).filter(Boolean);
		const searchText = [item.note, item.author, subCategory, ...linkLabels]
			.filter(Boolean)
			.join(" · ");

		return {
			kind: "resource",
			id: anchorId,
			url,
			paths: [url],
			title: item.title,
			description: item.note,
			category: categoryLabel,
			categoryRaw: item.category,
			meta,
			tags: [...item.tags],
			date: "",
			excerpt: item.note.slice(0, 400),
			searchText,
		};
	});
}

export function buildDiarySearchItems(
	items: DiaryEntry[],
	categoryLabel: string,
): SearchIndexItem[] {
	return items.map((item) => {
		const anchorId = `diary-${item.id}`;
		const url = `/diary/#${anchorId}`;
		const datePart = item.date.slice(0, 10);
		const numTag = `#${String(item.id).padStart(2, "0")}`;
		const plainText = stripHtmlPlainText(item.contentHtml);

		return {
			kind: "diary",
			id: anchorId,
			url,
			paths: [url],
			title: `${datePart} ${categoryLabel} ${numTag}`,
			description: plainText.slice(0, 180),
			category: categoryLabel,
			categoryRaw: "diary",
			meta: numTag,
			tags: [],
			date: datePart,
			excerpt: plainText.slice(0, 400),
			searchText: plainText,
		};
	});
}
