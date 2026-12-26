import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	ResourceValidationError,
	loadLearningResources,
} from "../src/utils/resources-loader.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function fixture(source) {
	const root = mkdtempSync(join(tmpdir(), "asround-resources-test-"));
	const directory = join(root, "src", "content", "resources");
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, "resources.md"), source, "utf8");
	return {
		root,
		cleanup() {
			rmSync(root, { recursive: true, force: true });
		},
	};
}

async function rejectsWith(source, pattern, extra = () => {}) {
	const fx = fixture(source);
	try {
		await assert.rejects(
			() => loadLearningResources({ rootDir: fx.root }),
			(error) => {
				assert.ok(
					error instanceof ResourceValidationError,
					`expected ResourceValidationError, got ${error?.name}: ${error?.message}`,
				);
				assert.match(error.message, /src\/content\/resources\/resources\.md:\d+/);
				assert.match(error.message, pattern);
				extra(error);
				return true;
			},
		);
	} finally {
		fx.cleanup();
	}
}

const VALID_ITEM = `### 示例资源
- author: 示例作者
- tags: 标签一, 标签二
- links:
  - [示例链接](https://example.com/resource)
- note: 这是一句推荐语。
`;

test("真实资源文件：3 条真实条目、3Blue1Brown 双链接、空书籍分类、标签聚合与 URL 合法", async () => {
	const loaded = await loadLearningResources({ rootDir: ROOT });
	assert.equal(loaded.items.length, 3);
	assert.deepEqual(loaded.counts, { course: 1, book: 0, article: 2 });
	assert.equal(loaded.counts.book, 0);

	const course = loaded.items.find((item) => item.category === "course");
	assert.ok(course);
	assert.match(course.title, /线性代数/);
	assert.match(course.title, /微积分/);
	assert.equal(course.author, "3Blue1Brown (Grant Sanderson)");
	assert.equal(course.links.length, 2);
	assert.deepEqual(
		course.links.map((link) => link.url),
		[
			"https://www.3blue1brown.com/topics/linear-algebra",
			"https://www.3blue1brown.com/",
		],
	);
	assert.ok(course.links.every((link) => link.label.trim().length > 0));
	assert.ok(course.note.trim().length > 0);

	const articles = loaded.items.filter((item) => item.category === "article");
	assert.equal(articles.length, 2);
	assert.ok(articles.some((item) => item.title.includes("按键去抖")));
	assert.ok(articles.some((item) => item.title.includes("FIFO")));
	assert.equal(
		articles.find((item) => item.title.includes("按键去抖")).links[0].url,
		"https://www.mr-wu.cn/in-depth-analysis-of-key-debouncing-technology-in-embedded-development/",
	);
	assert.equal(
		articles.find((item) => item.title.includes("FIFO")).links[0].url,
		"https://www.cnblogs.com/DoreenLiu/p/17348480.html",
	);

	for (const item of loaded.items) {
		assert.ok(item.id.trim().length > 0);
		assert.ok(item.tags.length > 0);
		assert.ok(item.links.length >= 1);
		for (const link of item.links) {
			const parsed = new URL(link.url);
			assert.ok(["http:", "https:"].includes(parsed.protocol));
		}
	}
	assert.equal(new Set(loaded.items.map((item) => item.id)).size, loaded.items.length);

	for (const tag of ["数学", "可视化", "嵌入式", "硬件", "消抖", "数字电路", "FPGA", "FIFO"]) {
		assert.ok(loaded.tags.includes(tag), `标签聚合缺少「${tag}」`);
	}
	assert.equal(new Set(loaded.tags).size, loaded.tags.length);
});

test("支持空分类、单链接、CRLF/BOM、注释模板与空行", async () => {
	const source = `\uFEFF<!--
说明一
说明二
说明三
-->\r\n\r\n# 学习推荐\r\n\r\n## 电子书籍\r\n\r\n<!--\r\n### 模板\r\n- links:\r\n  - [占位](https://example.com)\r\n- note: 占位\r\n-->\r\n\r\n## 博客与文章\r\n\r\n### 单链接条目\r\n- links: [唯一链接](https://example.com/only)\r\n- note: 单链接也可以。\r\n`;
	const fx = fixture(source);
	try {
		const loaded = await loadLearningResources({ rootDir: fx.root });
		assert.equal(loaded.items.length, 1);
		assert.deepEqual(loaded.counts, { course: 0, book: 0, article: 1 });
		assert.equal(loaded.items[0].links.length, 1);
		assert.equal(loaded.items[0].links[0].label, "唯一链接");
		assert.equal(loaded.items[0].links[0].url, "https://example.com/only");
		assert.equal(loaded.items[0].author, undefined);
		assert.deepEqual(loaded.items[0].tags, []);
	} finally {
		fx.cleanup();
	}
});

test("负向：未知分类报错并带文件名与行号", async () => {
	await rejectsWith(
		`# 学习推荐\n\n## 视频\n\n${VALID_ITEM}`,
		/未知的资源分类「视频」/,
		(error) => {
			assert.equal(error.file, "src/content/resources/resources.md");
			assert.equal(error.line, 3);
		},
	);
});

test("负向：非法协议 javascript: 报错", async () => {
	await rejectsWith(
		`## 博客与文章\n\n### 危险链接\n- links:\n  - [点我](javascript:alert(1))\n- note: 不应通过。\n`,
		/http\/https|协议/,
		(error) => {
			assert.equal(error.line, 5);
		},
	);
	await rejectsWith(
		`## 博客与文章\n\n### 相对链接\n- links:\n  - [站内](/posts/foo/)\n- note: 也不应通过。\n`,
		/http\/https|协议/,
	);
});

test("负向：缺少链接报错", async () => {
	await rejectsWith(
		`## 网络课程\n\n### 没有链接\n- author: 某人\n- note: 只有推荐语。\n`,
		/缺少有效链接/,
		(error) => {
			assert.equal(error.line, 3);
		},
	);
	await rejectsWith(
		`## 网络课程\n\n### 空链接列表\n- links:\n- note: 链接列表是空的。\n`,
		/缺少有效链接/,
	);
});

test("负向：空 note 或缺少 note 报错", async () => {
	await rejectsWith(
		`## 网络课程\n\n### 空推荐语\n- links:\n  - [链接](https://example.com/a)\n- note:   \n`,
		/note 推荐语不能为空/,
		(error) => {
			assert.equal(error.line, 6);
		},
	);
	await rejectsWith(
		`## 网络课程\n\n### 没有推荐语\n- links:\n  - [链接](https://example.com/a)\n`,
		/note 推荐语不能为空/,
	);
});

test("负向：同一分类内重复标题报错", async () => {
	await rejectsWith(
		`## 网络课程\n\n### 同名条目\n- links:\n  - [一](https://example.com/a)\n- note: 一。\n\n### 同名条目\n- links:\n  - [二](https://example.com/b)\n- note: 二。\n`,
		/重复标题「同名条目」/,
		(error) => {
			assert.equal(error.line, 8);
		},
	);
});

test("负向：同一分类内重复 URL 报错，不同分类允许同一 URL", async () => {
	await rejectsWith(
		`## 网络课程\n\n### 第一条\n- links:\n  - [一](https://example.com/same)\n- note: 一。\n\n### 第二条\n- links:\n  - [二](https://example.com/same)\n- note: 二。\n`,
		/重复链接/,
		(error) => {
			assert.equal(error.line, 10);
		},
	);
	const fx = fixture(`## 网络课程\n\n### 课程\n- links:\n  - [一](https://example.com/same)\n- note: 课程。\n\n## 博客与文章\n\n### 文章\n- links:\n  - [二](https://example.com/same)\n- note: 文章。\n`);
	try {
		const loaded = await loadLearningResources({ rootDir: fx.root });
		assert.equal(loaded.items.length, 2);
	} finally {
		fx.cleanup();
	}
});

test("负向：未知字段、无效链接格式、条目缺少分类均报错", async () => {
	await rejectsWith(
		`## 网络课程\n\n### 拼错字段\n- auther: 某人\n- links:\n  - [链接](https://example.com/a)\n- note: 说明。\n`,
		/未知字段「auther」/,
	);
	await rejectsWith(
		`## 网络课程\n\n### 链接格式错误\n- links:\n  - 纯文本链接\n- note: 说明。\n`,
		/链接格式应为/,
	);
	await rejectsWith(
		`### 无分类条目\n- links:\n  - [链接](https://example.com/a)\n- note: 说明。\n`,
		/必须写在 ## 分类标题之下/,
	);
});

test("负向：数据文件不存在报错", async () => {
	const root = mkdtempSync(join(tmpdir(), "asround-resources-empty-"));
	try {
		await assert.rejects(
			() => loadLearningResources({ rootDir: root }),
			(error) => {
				assert.ok(error instanceof ResourceValidationError);
				assert.match(error.message, /src\/content\/resources\/resources\.md:1/);
				assert.match(error.message, /不存在/);
				return true;
			},
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
