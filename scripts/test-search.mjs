import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadDiaryEntries } from "../src/utils/diary-loader.ts";
import { loadReadingExcerpts } from "../src/utils/excerpts-loader.ts";
import { loadLearningResources } from "../src/utils/resources-loader.ts";
import { cleanSearchText } from "../src/utils/search-markdown.ts";
import {
	buildDiarySearchItems,
	buildExcerptSearchItems,
	buildResourceSearchItems,
	canonicalSearchKey,
	highlightSearchText,
	isStructuredCollectionPath,
	matchesSearchText,
	matchingSearchExcerpt,
	searchResultUrl,
} from "../src/utils/search-utils.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("引号与标点归一化：直弯引号双向匹配、保留原文弯引号高亮且尊重大小写开关", () => {
	const curly = "I’ll be all the poets, I’ll kill them all.";
	assert.equal(matchesSearchText(curly, "I'll", false), true);
	assert.equal(matchesSearchText(curly, "i'll", false), true);
	assert.equal(matchesSearchText(curly, "I'll", true), true);
	assert.equal(matchesSearchText(curly, "i'll", true), false);

	const straight = "I'll be all the poets.";
	assert.equal(matchesSearchText(straight, "I’ll", false), true);
	assert.equal(matchesSearchText(straight, "I‘ll", true), true);

	const highlighted = highlightSearchText(curly, "I'll", false);
	assert.equal(
		highlighted,
		'<mark class="search-match">I’ll</mark> be all the poets, <mark class="search-match">I’ll</mark> kill them all.',
	);

	const cnQuotes = "“你想象我是什么风格？”她笑道";
	assert.equal(matchesSearchText(cnQuotes, '"你想象', false), true);
	assert.match(
		highlightSearchText(cnQuotes, '"你想象', false),
		/<mark class="search-match">“你想象<\/mark>/,
	);
});

test("长文章全文检索：后半段关键词不被 3000 字截断，摘要居中截取并高亮", () => {
	const raw = readFileSync(
		join(ROOT, "src", "content", "posts", "2026-10-02_Summer-camp", "index.md"),
		"utf8",
	);
	const body = raw.replace(/^---[\s\S]*?---\s*/, "");
	const plain = cleanSearchText(body);

	assert.ok(plain.length > 8000, `预期长文纯文本超过 8000 字，实际 ${plain.length}`);
	const firstPos = plain.indexOf("看到");
	assert.ok(firstPos > 3000, `「看到」出现在长文后半段（实际位置 ${firstPos}）`);

	assert.equal(matchesSearchText(plain, "看到", false), true);
	const excerpt = matchingSearchExcerpt(plain, "看到", false);
	assert.ok(excerpt.includes("看到"), `居中摘要必须包含「看到」：${excerpt}`);
	assert.ok(excerpt.startsWith("…"), `后段命中摘要应带左侧省略号：${excerpt}`);
	assert.ok(!excerpt.includes("听一位朋友说梦话"), "摘要不得退回文章开头");

	const html = highlightSearchText(excerpt, "看到", false);
	assert.match(html, /<mark class="search-match">看到<\/mark>/);

	// 负向：仅分散出现单字「看」和「到」时不得误匹配完整词「看到」
	assert.equal(matchesSearchText("上午先看了教室，中午才到达食堂。", "看到", false), false);
});

test("读书摘录条目级索引：动态读取 excerpts.md，每条带独立锚点且 I'll 命中 I’ll", async () => {
	const excerpts = await loadReadingExcerpts({ rootDir: ROOT });
	const indexed = buildExcerptSearchItems(excerpts.items, "读书摘录");

	assert.equal(indexed.length, excerpts.total);
	assert.equal(new Set(indexed.map((item) => canonicalSearchKey(item.url))).size, indexed.length);

	for (const item of indexed) {
		assert.equal(item.kind, "excerpt");
		assert.equal(item.category, "读书摘录");
		assert.match(item.url, /^\/excerpts\/#excerpt-.+/);
		assert.ok(isStructuredCollectionPath(item.url));
	}

	const illMatches = indexed.filter((item) =>
		matchesSearchText(`${item.title} ${item.searchText}`, "I'll", false),
	);
	assert.ok(illMatches.length >= 1, "应至少命中一条含 I’ll 的真实读书摘录");
	for (const hit of illMatches) {
		const snippet = matchingSearchExcerpt(hit.searchText, "I'll", false);
		assert.ok(snippet.length > 0, `摘录摘要应定位到匹配片段（${hit.id}）`);
		assert.match(
			highlightSearchText(snippet, "I'll", false),
			/<mark class="search-match">I['‘’ʼ＇]ll<\/mark>/i,
		);
		const targetUrl = searchResultUrl(hit.url, "I'll", false);
		assert.match(targetUrl, /^\/excerpts\/\?highlight=I%27ll#excerpt-/);
	}
});

test("学习分享条目级索引：动态读取 resources.md，精准命中标题/正文/标签且带唯一锚点", async () => {
	const resources = await loadLearningResources({ rootDir: ROOT });
	const indexed = buildResourceSearchItems(resources.items, "学习分享", {
		course: "网络课程",
		book: "电子书籍",
		article: "博客与文章",
	});

	assert.equal(indexed.length, resources.items.length);
	assert.equal(new Set(indexed.map((item) => canonicalSearchKey(item.url))).size, indexed.length);

	for (const item of indexed) {
		assert.equal(item.kind, "resource");
		assert.equal(item.category, "学习分享");
		assert.match(item.url, /^\/resources\/#resource-.+/);
		assert.ok(isStructuredCollectionPath(item.url));
	}

	const targetResource = resources.items.find((item) => item.title.includes("线性代数"));
	assert.ok(targetResource, "真实 resources.md 应包含「线性代数」相关条目");

	const hits = indexed.filter((item) =>
		matchesSearchText(`${item.title} ${item.meta} ${item.tags.join(" ")} ${item.searchText}`, "线性代数", false),
	);
	assert.ok(hits.some((item) => item.title === targetResource.title));
	const hit = hits.find((item) => item.title === targetResource.title);
	assert.match(
		highlightSearchText(hit.title, "线性代数", false),
		/<mark class="search-match">线性代数<\/mark>/,
	);
	const snippet = matchingSearchExcerpt(hit.searchText, "线性代数", false);
	if (snippet) {
		assert.match(
			highlightSearchText(snippet, "线性代数", false),
			/<mark class="search-match">线性代数<\/mark>/,
		);
	}
});

test("随记条目级索引：动态读取 diary，纯文本无残留 HTML 标签且锚点唯一", async () => {
	const diary = await loadDiaryEntries({ rootDir: ROOT });
	const indexed = buildDiarySearchItems(diary, "随记");

	assert.equal(indexed.length, diary.length);
	assert.equal(new Set(indexed.map((item) => canonicalSearchKey(item.url))).size, indexed.length);
	for (const item of indexed) {
		assert.equal(item.kind, "diary");
		assert.equal(item.category, "随记");
		assert.match(item.url, /^\/diary\/#diary-\d+$/);
		assert.ok(!/<[a-z][\s\S]*>/i.test(item.searchText), `随记索引不应残留 HTML 标签：${item.id}`);
	}
});

test("正文中的比较符不会跨行吞掉段落，中文尖括号不是 HTML", () => {
	assert.equal(cleanSearchText("a < b\n\n中间正文段落\n\nc > d"), "a < b 中间正文段落 c > d");
	assert.equal(cleanSearchText("预算 < 2000 元\n\n负偏移 (<0)\n\n<u>后文</u>"), "预算 < 2000 元 负偏移 (<0) 后文");
	assert.equal(cleanSearchText('::github{repo="example/project"}\n相邻正文'), "example/project 相邻正文");
	assert.equal(cleanSearchText("<月光照不到>"), "<月光照不到>");
	assert.equal(cleanSearchText('<!--草稿\n\n注释--><u class="demo">下划线内容</u>'), "下划线内容");
});

test("保留行内代码、围栏代码及技术符号，不把代码当成 HTML 或 Markdown", () => {
	const plain = cleanSearchText([
		"快捷键 `Ctrl+Shift+P` 和 `a_b`",
		"```py", "def extract_pages():", "    return PdfWriter()", "```",
		"~~~html", "<code>foo_bar</code>", "~~~",
	].join("\n"));
	assert.equal(plain, "快捷键 Ctrl+Shift+P 和 a_b def extract_pages(): return PdfWriter() <code>foo_bar</code>");
});

test("保留公式里的技术词、标题、引文、表格、链接和相邻正文", () => {
	const text = cleanSearchText("# 标题\n\n> 引文\n\n| 表格 |\n| --- |\n| [链接](https://example.org) |\n\n前文 $T_clk$ 后文\n\n$$\na_b < 0\n$$");
	for (const word of ["标题", "引文", "表格", "链接", "前文", "T_clk", "后文", "a_b < 0"]) assert.ok(text.includes(word), word);
	assert.ok(!text.includes("example.org"));
	const formula = cleanSearchText(String.raw`$$\frac{T_clk}{delay}$$`);
	assert.ok(formula.includes("T_clk") && formula.includes("delay"));
	assert.doesNotMatch(formula, /\\frac|\$\$/);
});

test("学习分享标题、作者、描述、标签及每个链接名均可独立命中并高亮", async () => {
	const { items } = await loadLearningResources({ rootDir: ROOT });
	for (const resource of items) {
		const [entry] = buildResourceSearchItems([resource], "学习分享", { course: "课程", book: "书籍", article: "文章" });
		for (const value of [resource.title, resource.author, resource.note, ...resource.tags, ...resource.links.map(link => link.label)].filter(Boolean)) {
			assert.ok(entry.searchText.includes(value), value);
			const query = `"${value}"`;
			assert.ok(matchesSearchText(entry.searchText, query), value);
			assert.match(highlightSearchText(matchingSearchExcerpt(entry.searchText, query), query), /<mark class="search-match">/, value);
		}
	}
});
