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
		.replace(/[#>*_`~|{}^\\-]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

export type SearchArticle = {
	id: string;
	url: string;
	paths: string[];
	title?: string;
	description?: string;
	tags?: string[];
};

export type SearchResultItem = {
	url: string;
	title: string;
	excerpt: string;
	category?: string;
	tags?: string[];
	date?: string;
	rawText?: string;
};

function pathname(value: string): string {
	const path = new URL(value, "https://search.local").pathname;
	try {
		return decodeURIComponent(path).replace(/\/+$/, "") || "/";
	} catch {
		return path.replace(/\/+$/, "") || "/";
	}
}

export function findSearchArticle(
	url: string,
	articles: SearchArticle[],
): SearchArticle | undefined {
	const path = pathname(url);
	return articles.find((article) =>
		article.paths.some((candidate) => pathname(candidate) === path),
	);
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
	return terms.map((term) => term.replace(/^"|"$/g, "")).filter(Boolean);
}

export function matchesSearchText(
	text: string,
	keyword: string,
	matchCase = false,
): boolean {
	const normalized = text.replace(/\u200b/g, "");
	const haystack = matchCase ? normalized : normalized.toLocaleLowerCase();
	return searchTerms(keyword).every((term) =>
		haystack.includes(matchCase ? term : term.toLocaleLowerCase()),
	);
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
		terms
			.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
			.join("|"),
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
	const clean = text.replace(/\u200b/g, "");
	const match = searchPattern(keyword, matchCase)?.exec(clean);
	if (!match) return "";
	const start = Math.max(0, match.index - 60);
	const end = Math.min(clean.length, match.index + match[0].length + 100);
	return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
}
