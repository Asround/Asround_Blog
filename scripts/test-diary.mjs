import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
	DiaryValidationError,
	loadDiaryEntries,
	parseDiaryDateValue,
} from "../src/utils/diary-loader.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function fixture(files = {}) {
	const root = mkdtempSync(join(tmpdir(), "asround-diary-test-"));
	mkdirSync(join(root, "src", "content", "diary"), { recursive: true });
	mkdirSync(join(root, "public"), { recursive: true });
	for (const [name, source] of Object.entries(files)) {
		writeFileSync(join(root, "src", "content", "diary", name), source, "utf8");
	}
	return {
		root,
		async image(relative, width, height) {
			const target = join(root, "public", relative);
			mkdirSync(dirname(target), { recursive: true });
			await sharp({
				create: {
					width,
					height,
					channels: 3,
					background: { r: 30, g: 20, b: 10 },
				},
			})
				.png()
				.toFile(target);
			return target;
		},
		cleanup() {
			rmSync(root, { recursive: true, force: true });
		},
	};
}

async function rejectsWith(source, pattern, extra = () => {}) {
	const fx = fixture({ "2026.md": source });
	try {
		await assert.rejects(
			() => loadDiaryEntries({ rootDir: fx.root }),
			(error) => {
				assert.ok(
					error instanceof DiaryValidationError,
					`expected DiaryValidationError, got ${error?.name}: ${error?.message}`,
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

test("时间解析：无时区按东八区，显式时区保留并归一化偏移", () => {
	assert.deepEqual(parseDiaryDateValue("2026-12-15 23:00"), {
		iso: "2026-12-15T23:00:00+08:00",
		timestamp: Date.UTC(2026, 11, 15, 15, 0, 0),
		shanghaiDate: "2026-12-15",
	});
	assert.deepEqual(parseDiaryDateValue("2026-12-15 23:00:30"), {
		iso: "2026-12-15T23:00:30+08:00",
		timestamp: Date.UTC(2026, 11, 15, 15, 0, 30),
		shanghaiDate: "2026-12-15",
	});
	assert.deepEqual(parseDiaryDateValue("2026-12-15T15:00:00Z"), {
		iso: "2026-12-15T15:00:00+00:00",
		timestamp: Date.UTC(2026, 11, 15, 15, 0, 0),
		shanghaiDate: "2026-12-15",
	});
	assert.deepEqual(parseDiaryDateValue("2026-12-15T15:00:00-05:00"), {
		iso: "2026-12-15T15:00:00-05:00",
		timestamp: Date.UTC(2026, 11, 15, 20, 0, 0),
		shanghaiDate: "2026-12-16",
	});
	assert.equal(
		parseDiaryDateValue("2024-02-29 12:00").iso,
		"2024-02-29T12:00:00+08:00",
	);
	for (const invalid of [
		"2026-02-30 12:00",
		"2025-02-29 10:00",
		"2026-13-01 00:00",
		"2026-05-01 25:00",
		"2026-05-01 10:60",
		"2026-01-01",
		"2026-01-01 10:00:00+25:00",
	]) {
		assert.throws(() => parseDiaryDateValue(invalid), /时间|月份|日期|小时|分钟|秒|时区|日历/, invalid);
	}
});

test("真实随记：13 条、自动编号 #01–#13、东八区 ISO、Markdown 链接与 12 张图片尺寸", async () => {
	const entries = await loadDiaryEntries({ rootDir: ROOT });
	assert.equal(entries.length, 13);
	assert.deepEqual(
		entries.map((entry) => entry.id),
		[13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
	);
	assert.ok(entries.every((entry) => entry.date.endsWith("+08:00")));
	assert.equal(entries[0].date, "2027-01-01T19:30:00+08:00");
	assert.equal(entries.at(-1).date, "2026-02-08T12:30:00+08:00");
	for (let index = 1; index < entries.length; index++) {
		assert.ok(
			entries[index - 1].timestamp > entries[index].timestamp,
			"页面输出必须按时间倒序",
		);
	}

	const id2 = entries.find((entry) => entry.id === 2);
	assert.ok(
		id2.contentHtml.includes(
			'<a href="/posts/26-03-06_personal-computer/">装机分享博客</a>',
		),
	);
	assert.ok(!id2.contentHtml.includes("text-[var(--primary)]"));
	assert.ok(entries.every((entry) => !entry.contentHtml.includes("<img")));

	const id13 = entries.find((entry) => entry.id === 13);
	assert.ok(id13.contentHtml.includes("新年快乐"));
	assert.equal(id13.images.length, 0);

	const id12 = entries.find((entry) => entry.id === 12);
	assert.ok(id12.contentHtml.includes("重构了博客的视觉风格"));
	assert.match(id12.contentHtml, /<br\s*\/?>/);

	const images = entries.flatMap((entry) => entry.images);
	assert.equal(images.length, 12);
	assert.ok(
		images.every(
			(image) =>
				image.src.startsWith("/images/diary/") &&
				image.width > 0 &&
				image.height > 0,
		),
	);
	assert.deepEqual(id2.images.map((image) => image.src), [
		"/images/diary/2026-03-06/PC1.jpg",
		"/images/diary/2026-03-06/PC2.webp",
		"/images/diary/2026-03-06/PC3.webp",
	]);
	assert.equal(entries.find((entry) => entry.id === 10).images.length, 2);
	for (const id of [3, 6, 8]) {
		assert.equal(entries.find((entry) => entry.id === id).images.length, 0);
	}
});

test("短文件名与完整路径图片、自定义 alt、Markdown 渲染、代码块内 ## 不误切分", async () => {
	const fx = fixture({
		"2026.md": `# 2026 随记

## 2026-01-02 08:05

第一行
第二行，**加粗**、*斜体*、\`代码\` 与 [链接](/Personal-computer/)。

> 引用段落

![](pic.png)

## 2026-01-01 00:00

![自定义说明](/images/diary/2026-01-01/full.png)

\`\`\`md
## 2026-12-31 23:59
代码块里的标题不是条目
\`\`\`
`,
		".2027.md": "## 不是日期\n\n这个隐藏文件必须被忽略",
		"notes.md": "## 也不是日期\n\n非年份文件必须被忽略",
	});
	try {
		await fx.image("images/diary/2026-01-02/pic.png", 6, 4);
		await fx.image("images/diary/2026-01-01/full.png", 5, 7);
		const entries = await loadDiaryEntries({ rootDir: fx.root });
		assert.equal(entries.length, 2);
		assert.deepEqual(entries.map((entry) => entry.id), [2, 1]);

		const first = entries[0];
		assert.equal(first.date, "2026-01-02T08:05:00+08:00");
		assert.equal(first.images.length, 1);
		assert.equal(first.images[0].src, "/images/diary/2026-01-02/pic.png");
		assert.equal(first.images[0].alt, "");
		assert.equal(first.images[0].width, 6);
		assert.equal(first.images[0].height, 4);
		assert.ok(first.contentHtml.includes("<strong>加粗</strong>"));
		assert.ok(first.contentHtml.includes("<em>斜体</em>"));
		assert.ok(first.contentHtml.includes("<code>代码</code>"));
		assert.ok(
			first.contentHtml.includes('<a href="/Personal-computer/">链接</a>'),
		);
		assert.ok(first.contentHtml.includes("<blockquote>"));
		assert.match(first.contentHtml, /<br\s*\/?>/);
		assert.ok(!first.contentHtml.includes("<img"));

		const second = entries[1];
		assert.equal(second.id, 1);
		assert.equal(second.images.length, 1);
		assert.equal(second.images[0].src, "/images/diary/2026-01-01/full.png");
		assert.equal(second.images[0].alt, "自定义说明");
		assert.equal(second.images[0].width, 5);
		assert.equal(second.images[0].height, 7);
		assert.equal(second.line, 12);
		assert.ok(second.contentHtml.startsWith("<pre><code"));
		assert.ok(second.contentHtml.includes("## 2026-12-31 23:59"));
		assert.ok(second.contentHtml.includes("代码块里的标题不是条目"));
		assert.ok(!second.contentHtml.includes("<img"));
		assert.ok(!entries.some((entry) => entry.date.startsWith("2026-12-31")));
	} finally {
		fx.cleanup();
	}
});

test("仅图片条目合法且不残留空段落；原始 HTML 被转义不会注入脚本", async () => {
	const fx = fixture({
		"2026.md": `# 2026 随记

## 2026-02-01 10:00

![](pic.png)

## 2026-01-01 10:00

<script>alert(1)</script>
[危险](javascript:alert(1))
`,
	});
	try {
		await fx.image("images/diary/2026-02-01/pic.png", 4, 4);
		const entries = await loadDiaryEntries({ rootDir: fx.root });
		assert.equal(entries.length, 2);
		const imageOnly = entries.find((entry) => entry.id === 2);
		assert.equal(imageOnly.contentHtml, "");
		assert.equal(imageOnly.images.length, 1);
		const xss = entries.find((entry) => entry.id === 1);
		assert.ok(!xss.contentHtml.includes("<script"));
		assert.ok(!/href="javascript:/i.test(xss.contentHtml));
		assert.ok(xss.contentHtml.includes("&lt;script&gt;"));
	} finally {
		fx.cleanup();
	}
});

test("跨年份文件按时间升序自动编号，页面输出倒序", async () => {
	const fx = fixture({
		"2025.md": `# 2025 随记\n\n## 2025-12-31 23:00\n\n旧年最后一条\n`,
		"2026.md": `# 2026 随记\n\n## 2026-01-01 00:30\n\n新年第一条\n`,
	});
	try {
		const entries = await loadDiaryEntries({ rootDir: fx.root });
		assert.deepEqual(
			entries.map((entry) => ({
				id: entry.id,
				date: entry.date,
			})),
			[
				{ id: 2, date: "2026-01-01T00:30:00+08:00" },
				{ id: 1, date: "2025-12-31T23:00:00+08:00" },
			],
		);
	} finally {
		fx.cleanup();
	}
});

test("非法日期报错包含文件名、行号与标题", async () => {
	for (const heading of [
		"2026-02-30 12:00",
		"2026-13-01 00:00",
		"2026-05-01 25:00",
	]) {
		await rejectsWith(
			`# 2026 随记\n\n## ${heading}\n\n正文\n`,
			new RegExp(`src/content/diary/2026\\.md:3.*${heading}`),
		);
	}
	await rejectsWith(
		"# 2026 随记\n\n## 不是日期\n\n正文\n",
		/src\/content\/diary\/2026\.md:3.*不是日期/,
	);
});

test("缺失图片直接抛错（包含文件名、行号、路径与条目）", async () => {
	await rejectsWith(
		`# 2026 随记\n\n## 2026-01-01 10:00\n\n![](/images/diary/2026-01-01/missing.webp)\n`,
		/missing\.webp/,
		(error) => {
			assert.match(error.message, /src\/content\/diary\/2026\.md:5/);
			assert.match(error.message, /2026-01-01 10:00/);
		},
	);
});

test("无效图片文件（无法读取宽高）直接抛错", async () => {
	const fx = fixture({
		"2026.md": `# 2026 随记\n\n## 2026-01-01 10:00\n\n正文\n\n![](/images/diary/2026-01-01/broken.png)\n`,
	});
	try {
		const target = join(fx.root, "public", "images", "diary", "2026-01-01", "broken.png");
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, "not an image", "utf8");
		await assert.rejects(
			() => loadDiaryEntries({ rootDir: fx.root }),
			(error) => {
				assert.ok(error instanceof DiaryValidationError);
				assert.match(error.message, /broken\.png/);
				assert.match(error.message, /有效图片|无法读取宽高/);
				return true;
			},
		);
	} finally {
		fx.cleanup();
	}
});

test("空条目（无正文也无图片）报错", async () => {
	await rejectsWith(
		"# 2026 随记\n\n## 2026-01-01 10:00\n\n   \n",
		/src\/content\/diary\/2026\.md:3.*既无有效正文也无图片/,
	);
});

test("重复时间戳（精确到秒，跨时区写法相同瞬间）报错", async () => {
	await rejectsWith(
		"# 2026 随记\n\n## 2026-01-01 10:00\n\n正文一\n\n## 2026-01-01T02:00:00Z\n\n正文二\n",
		/重复时间戳/,
		(error) => {
			assert.match(error.message, /src\/content\/diary\/2026\.md:7/);
			assert.match(error.message, /2026-01-01T02:00:00Z/);
		},
	);
});

test("文件无条目、目录无年份文件均报错", async () => {
	await rejectsWith("# 2026 随记\n\n只有前导标题\n", /没有任何/);
	const fx = fixture({ ".2026.md": "## 2026-01-01 10:00\n\n正文\n", "notes.md": "x" });
	try {
		await assert.rejects(
			() => loadDiaryEntries({ rootDir: fx.root }),
			/没有找到 YYYY\.md/,
		);
	} finally {
		fx.cleanup();
	}
});
