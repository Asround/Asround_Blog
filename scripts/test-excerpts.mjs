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
	const result = await loadReadingExcerpts({ rootDir: ROOT });
	assert.equal(result.total, 3);
	assert.equal(result.items.length, 3);
	assert.deepEqual(result.books, [
		{ title: "活着", author: "余华", count: 1 },
		{ title: "银河系漫游指南", author: "道格拉斯·亚当斯", count: 1 },
		{ title: "小王子", author: "圣埃克苏佩里", count: 1 },
	]);

	const [first, second, third] = result.items;
	assert.equal(first.index, 1);
	assert.equal(first.book, "活着");
	assert.equal(first.author, "余华");
	assert.equal(
		first.quoteText,
		"人是为了活着本身而活着的，而不是为了活着之外的任何事物所活着。",
	);
	assert.equal(
		first.quoteHtml,
		"<p>人是为了活着本身而活着的，而不是为了活着之外的任何事物所活着。</p>",
	);
	assert.equal(first.note, "2026-12 · 读完随手记下");
	assert.equal(first.sourceFile, "src/content/excerpts/excerpts.md");
	assert.equal(typeof first.id, "string");
	assert.ok(first.id.length > 0);

	assert.equal(second.index, 2);
	assert.equal(second.book, "银河系漫游指南");
	assert.equal(second.author, "道格拉斯·亚当斯");
	assert.equal(second.quoteText, "不要惊慌。");
	assert.equal(second.note, undefined);

	assert.equal(third.index, 3);
	assert.equal(third.book, "小王子");
	assert.equal(third.author, "圣埃克苏佩里");
	assert.equal(
		third.quoteText,
		"真正重要的东西，用眼睛是看不见的，\n只有用心才能看得清。",
	);
	assert.match(third.quoteHtml, /<br\s*\/?>/, "多行引用应保留换行");
	assert.equal(third.note, undefined);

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
