import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	ExcerptValidationError,
	loadReadingExcerpts,
} from "../src/utils/excerpts-loader.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function fixture(files = {}) {
	const root = mkdtempSync(join(tmpdir(), "asround-excerpts-test-"));
	mkdirSync(join(root, "src", "content", "excerpts"), { recursive: true });
	for (const [name, source] of Object.entries(files)) {
		writeFileSync(join(root, "src", "content", "excerpts", name), source, "utf8");
	}
	return {
		root,
		cleanup() {
			rmSync(root, { recursive: true, force: true });
		},
	};
}

async function rejectsWith(source, pattern, extra = () => {}) {
	const fx = fixture({ "excerpts.md": source });
	try {
		await assert.rejects(
			() => loadReadingExcerpts({ rootDir: fx.root }),
			(error) => {
				assert.ok(
					error instanceof ExcerptValidationError,
					`expected ExcerptValidationError, got ${error?.name}: ${error?.message}`,
				);
				assert.match(error.message, pattern);
				extra(error);
				return true;
			},
		);
	} finally {
		fx.cleanup();
	}
}

test("真实数据：加载 excerpts.md，拆分书名/作者、解析批注并聚合书籍", async () => {
	const BOOK = "This Is How You Lose the Time War";
	const AUTHOR = "Amal El-Mohtar & Max Gladstone";
	const expectedQuotes = [
		"I revel in it, as one only revels in pursuits one does not need. The runner enjoys running when she need not flee a lion.",
		"If we’re to be at war, we might as well entertain one another.",
		"Perhaps someday they’ll assign us side by side, in some small village far upthread, deep cover, each watching each, and we can make tea together, trade books, report home sanitized accounts of each other’s doings. I think I’d still write letters, even then.",
		"I want to chase you, find you, I want to be eluded and teased and adored; I want to be defeated and victorious—I want you to cut me, sharpen me. I want to drink tea beside you in ten years or a thousand. Flowers grow far away on a planet they’ll call Cephalus, and these flowers bloom once a century, when the living star and its black-hole binary enter conjunction. I want to fix you a bouquet of them, gathered across eight hundred thousand years, so you can draw our whole engagement in a single breath, all the ages we’ve shaped together.",
		"I’ll be all the poets, I’ll kill them all and take each one’s place in turn, and every time love’s written in all the strands it will be to you.",
	];
	const expectedNotes = [
		"2026-12-15 · Chapter 6",
		"2026-12-15 · Chapter 6",
		"2026-12-18 · Chapter 12",
		"2026-12-20 · Chapter 16",
		"2026-12-20 · Chapter 18",
	];

	const result = await loadReadingExcerpts({ rootDir: ROOT });
	assert.equal(result.total, 5);
	assert.equal(result.items.length, 5);
	assert.deepEqual(result.books, [{ title: BOOK, author: AUTHOR, count: 5 }]);

	assert.deepEqual(
		result.items.map((item) => item.index),
		[1, 2, 3, 4, 5],
	);
	assert.deepEqual(
		result.items.map((item) => item.book),
		Array(5).fill(BOOK),
	);
	assert.deepEqual(
		result.items.map((item) => item.author),
		Array(5).fill(AUTHOR),
	);
	assert.deepEqual(
		result.items.map((item) => item.quoteText),
		expectedQuotes,
	);
	assert.deepEqual(
		result.items.map((item) => item.note),
		expectedNotes,
	);
	for (let index = 0; index < expectedQuotes.length; index++) {
		const item = result.items[index];
		assert.equal(item.quoteHtml, `<p>${expectedQuotes[index]}</p>`);
		assert.equal(item.sourceFile, "src/content/excerpts/excerpts.md");
		assert.equal(item.id, `${BOOK.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-")}-${index + 1}`);
	}

	const ids = new Set(result.items.map((item) => item.id));
	assert.equal(ids.size, result.items.length, "id 必须唯一");
});

test("书名解析：支持 ·、-、—、/ 分隔与省略作者", async () => {
	const fx = fixture({
		"excerpts.md": [
			"## 书名甲 · 作者甲",
			"> 摘录一",
			"",
			"## 书名乙 - 作者乙",
			"> 摘录二",
			"",
			"## 书名丙 — 作者丙",
			"> 摘录三",
			"",
			"## 书名丁 / 作者丁",
			"> 摘录四",
			"",
			"## 只有书名",
			"> 摘录五",
			"",
			"## Spider-Man",
			"> 摘录六",
			"",
		].join("\n"),
	});
	try {
		const result = await loadReadingExcerpts({ rootDir: fx.root });
		assert.equal(result.total, 6);
		assert.deepEqual(
			result.items.map((item) => [item.book, item.author]),
			[
				["书名甲", "作者甲"],
				["书名乙", "作者乙"],
				["书名丙", "作者丙"],
				["书名丁", "作者丁"],
				["只有书名", undefined],
				["Spider-Man", undefined],
			],
		);
		assert.equal(result.books.length, 6);
		assert.deepEqual(result.books[4], { title: "只有书名", count: 1 });
	} finally {
		fx.cleanup();
	}
});

test("多行、多段引用与批注解析", async () => {
	const fx = fixture({
		"excerpts.md": [
			"## 某书 · 某人",
			"",
			"> 第一行",
			"> 第二行",
			"- 页码 12",
			"",
			"> 第一段",
			">",
			"> 第二段",
			"",
			"- 与引用块隔了空行，不应作为批注",
			"",
		].join("\n"),
	});
	try {
		const result = await loadReadingExcerpts({ rootDir: fx.root });
		assert.equal(result.total, 2);
		const [multiLine, multiParagraph] = result.items;
		assert.equal(multiLine.quoteText, "第一行\n第二行");
		assert.match(multiLine.quoteHtml, /<br\s*\/?>/);
		assert.equal(multiLine.note, "页码 12");

		assert.equal(multiParagraph.quoteText, "第一段\n\n第二段");
		assert.equal(
			multiParagraph.quoteHtml,
			"<p>第一段</p>\n<p>第二段</p>",
		);
		assert.equal(multiParagraph.note, undefined);
		assert.deepEqual(result.books, [{ title: "某书", author: "某人", count: 2 }]);
	} finally {
		fx.cleanup();
	}
});

test("多文件合并、同名书籍聚合与 `---` 分隔符", async () => {
	const fx = fixture({
		"2026.md": [
			"## 某书 · 某人",
			"",
			"> 来自 2026.md 的摘录",
			"",
		].join("\n"),
		"excerpts.md": [
			"## 另一本书",
			"",
			"> 第一条",
			"",
			"---",
			"",
			"> 第二条",
			"",
			"## 某书 · 某人",
			"",
			"> 来自 excerpts.md 的摘录",
			"",
		].join("\n"),
	});
	try {
		const result = await loadReadingExcerpts({ rootDir: fx.root });
		assert.equal(result.total, 4);
		assert.deepEqual(
			result.items.map((item) => [item.index, item.book, item.sourceFile]),
			[
				[1, "某书", "src/content/excerpts/2026.md"],
				[2, "另一本书", "src/content/excerpts/excerpts.md"],
				[3, "另一本书", "src/content/excerpts/excerpts.md"],
				[4, "某书", "src/content/excerpts/excerpts.md"],
			],
		);
		assert.deepEqual(result.books, [
			{ title: "某书", author: "某人", count: 2 },
			{ title: "另一本书", count: 2 },
		]);
	} finally {
		fx.cleanup();
	}
});

test("安全渲染：HTML 转义与 Markdown 清理", async () => {
	const fx = fixture({
		"excerpts.md": [
			"## 安全测试",
			"",
			"> 正文 **加粗** 与 `代码` 以及 [链接](https://example.com) 和 <script>alert(1)</script>",
			"> 还有 [坏链接](javascript:alert(1)) 与 <img src=x onerror=alert(1)>",
			"",
		].join("\n"),
	});
	try {
		const result = await loadReadingExcerpts({ rootDir: fx.root });
		assert.equal(result.total, 1);
		const [item] = result.items;

		assert.ok(item.quoteHtml.includes("<strong>加粗</strong>"));
		assert.ok(item.quoteHtml.includes("<code>代码</code>"));
		assert.ok(item.quoteHtml.includes('<a href="https://example.com">链接</a>'));
		assert.ok(
			item.quoteHtml.includes("&lt;script&gt;alert(1)&lt;/script&gt;"),
			"script 标签必须被转义为文本",
		);
		assert.ok(
			item.quoteHtml.includes("&lt;img src=x onerror=alert(1)&gt;"),
			"img 标签必须被转义为文本",
		);
		assert.ok(!/<script/i.test(item.quoteHtml), "不得输出可执行 script 标签");
		assert.ok(!/<img/i.test(item.quoteHtml), "不得输出 img 标签");
		assert.ok(
			!/<a\s[^>]*href\s*=\s*["']?javascript:/i.test(item.quoteHtml),
			"不得输出 javascript: 链接",
		);

		assert.ok(item.quoteText.includes("正文 加粗 与 代码 以及 链接 和 <script>alert(1)</script>"));
		assert.ok(!item.quoteText.includes("**"));
		assert.ok(!item.quoteText.includes("[链接]"));
	} finally {
		fx.cleanup();
	}
});

test("空态与忽略内容：空目录、缺失目录、注释与代码块", async () => {
	const emptyDir = fixture();
	try {
		assert.deepEqual(await loadReadingExcerpts({ rootDir: emptyDir.root }), {
			items: [],
			books: [],
			total: 0,
		});
	} finally {
		emptyDir.cleanup();
	}

	const noDir = mkdtempSync(join(tmpdir(), "asround-excerpts-test-"));
	try {
		assert.deepEqual(await loadReadingExcerpts({ rootDir: noDir }), {
			items: [],
			books: [],
			total: 0,
		});
	} finally {
		rmSync(noDir, { recursive: true, force: true });
	}

	const fx = fixture({
		"excerpts.md": [
			"<!--",
			"## 注释里的假书",
			"> 注释里的假引用",
			"-->",
			"",
			"```markdown",
			"## 代码块里的假书",
			"> 代码块里的假引用",
			"```",
			"",
			"## 真书",
			"",
			"> 真引用",
			"",
		].join("\n"),
	});
	try {
		const result = await loadReadingExcerpts({ rootDir: fx.root });
		assert.equal(result.total, 1);
		assert.equal(result.items[0].book, "真书");
		assert.equal(result.items[0].quoteText, "真引用");
	} finally {
		fx.cleanup();
	}
});

test("负向校验：孤立引用、空书名、空引用块、空书段均报错并带文件名与行号", async () => {
	await rejectsWith(
		["> 孤立的引用", "", "## 活着 · 余华", "> 正文", ""].join("\n"),
		/引用块出现在任何 `## 书名` 标题之前/,
		(error) => {
			assert.equal(error.file, "src/content/excerpts/excerpts.md");
			assert.equal(error.line, 1);
		},
	);

	await rejectsWith(
		["## ", "> 正文", ""].join("\n"),
		/书名不能为空/,
		(error) => {
			assert.equal(error.file, "src/content/excerpts/excerpts.md");
			assert.equal(error.line, 1);
		},
	);

	await rejectsWith(
		["## 活着 · 余华", "", ">", ""].join("\n"),
		/引用块为空/,
		(error) => {
			assert.equal(error.line, 3);
		},
	);

	await rejectsWith(
		["## 活着 · 余华", ">    ", ""].join("\n"),
		/引用块为空/,
		(error) => {
			assert.equal(error.line, 2);
		},
	);

	await rejectsWith(
		["## 只有书名的空段", "", ""].join("\n"),
		/没有任何摘录/,
		(error) => {
			assert.equal(error.line, 1);
		},
	);
});
