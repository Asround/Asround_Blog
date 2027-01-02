#!/usr/bin/env node
/**
 * prove-it.mjs — end-to-end browser verification for the blog.
 *
 * What it proves (in a real browser, not jsdom):
 *   1. Font guardrail passes — and actually catches a violation (negative test).
 *   2. Prose font stack + blockquote/heading/math relative scaling with --reading-font-size.
 *   3. Top search modal highlighting / case sensitivity / in-article locator.
 *   4. Archive highlighting / case toggle / category → tag narrowing / header nav highlight.
 *   5. Share poster, print prep, chapter permalink copy, TOC, inline image recovery.
 *   6. Homepage, adaptive album layouts, 404 → archive search focus.
 *   7. No pageerror and no local console errors at any point.
 *
 * Serving: in-process Node HTTP server over dist/ on 127.0.0.1:<ephemeral>.
 * Browser: local Microsoft Edge through playwright-core (headless).
 *
 * Usage: node scripts/prove-it.mjs
 */

import { spawnSync } from "node:child_process";
import { copyFileSync, createReadStream, existsSync, mkdirSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { loadReadingExcerpts } from "../src/utils/excerpts-loader.ts";
import { loadLearningResources } from "../src/utils/resources-loader.ts";
import { searchCases } from "./search-cases.mjs";
import { readMusicConfig } from "./music-playlist.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const SHOTS = join(ROOT, ".prove-it-screenshots");
const MUSIC_SHOTS = "C:/Users/Asround/AppData/Local/Temp/music-local";
const SEARCH_FIX_SHOTS = "C:/Users/Asround/AppData/Local/Temp/search-resources-fix";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const TEMP_BAD_CSS = join(ROOT, "src", "styles", "__tmp_bad_font_test.css");
const TEMP_BAD_CSS_CONTENT = "body { font-family: Geist, Georgia, serif; }\n";

const VIEWPORT = { width: 1440, height: 900 };
const OPEN_RANGE_CAP = 2 * 1024 * 1024;

/* ------------------------------------------------------------------------- */
/* Reporting                                                                  */
/* ------------------------------------------------------------------------- */

const steps = [];
let currentStep = null;

function startStep(id, title) {
	currentStep = { id, title, assertions: [], error: null };
	steps.push(currentStep);
	console.log(`\nCheck ${id} — ${title}`);
}

function pass(label, detail = "") {
	currentStep.assertions.push({ label, ok: true, detail });
	console.log(`  ✓ ${label}${detail ? ` — ${detail}` : ""}`);
}

function fail(label, detail = "") {
	currentStep.assertions.push({ label, ok: false, detail });
	console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
}

/** Soft assertion: records the outcome and keeps the check running. */
function expect(label, condition, detail = "") {
	if (condition) pass(label, detail);
	else fail(label, detail);
	return Boolean(condition);
}

/** Hard assertion: records the outcome and aborts the current step. */
function must(label, condition, detail = "") {
	if (expect(label, condition, detail)) return true;
	throw new Error(`${label}${detail ? ` (${detail})` : ""}`);
}

async function runStep(id, title, fn) {
	startStep(id, title);
	try {
		await fn();
	} catch (error) {
		currentStep.error = error instanceof Error ? error.message : String(error);
		console.log(`  ! step aborted — ${currentStep.error}`);
	}
}

const shots = [];
let page = null;

async function screenshot(name, options = {}) {
	const file = join(SHOTS, name);
	await page.screenshot({ path: file, ...options });
	shots.push(name);
	console.log(`  📷 ${name}`);
	return file;
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/* ------------------------------------------------------------------------- */
/* Static server for dist/                                                    */
/* ------------------------------------------------------------------------- */

const MIME = {
	".html": "text/html; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".gif": "image/gif",
	".ico": "image/x-icon",
	".woff2": "font/woff2",
	".woff": "font/woff",
	".ttf": "font/ttf",
	".txt": "text/plain; charset=utf-8",
	".xml": "application/xml; charset=utf-8",
	".pf_meta": "application/octet-stream",
	".pf_index": "application/octet-stream",
	".pf_fragment": "application/octet-stream",
	".pagefind": "application/wasm",
	".wasm": "application/wasm",
	".avif": "image/avif",
	".m4a": "audio/mp4",
};

function startStaticServer() {
	const server = createServer((request, response) => {
		let pathname;
		try {
			pathname = decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname);
		} catch {
			response.writeHead(400).end("Bad request");
			return;
		}

		// Deliberately un-decodable image used by the image-recovery check.
		// Serving 200 + broken bytes fires <img onerror> without a network
		// console error, so the console-error guard stays meaningful.
		if (pathname.startsWith("/__prove-it/")) {
			const body = Buffer.from("not-an-image");
			response.writeHead(200, { "content-type": "image/png", "content-length": String(body.length) });
			response.end(body);
			return;
		}

		let filePath = normalize(join(DIST, pathname));
		if (!filePath.startsWith(DIST + sep) && filePath !== DIST) {
			response.writeHead(403).end("Forbidden");
			return;
		}

		if (existsSync(filePath) && statSync(filePath).isDirectory()) {
			filePath = join(filePath, "index.html");
		}
		if (!existsSync(filePath) && existsSync(`${filePath}.html`)) {
			filePath = `${filePath}.html`;
		}

		if (!existsSync(filePath) || !statSync(filePath).isFile()) {
			response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
			response.end(`404 ${pathname}`);
			return;
		}

		const type = MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream";
		const total = statSync(filePath).size;
		const rangeHeader = request.headers.range;
		if (rangeHeader) {
			const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
			if (match && (match[1] || match[2])) {
				let start;
				let end;
				if (!match[1] && match[2]) {
					// Suffix range: bytes=-N
					const suffix = parseInt(match[2], 10);
					start = Math.max(0, total - suffix);
					end = total - 1;
					if (!(suffix > 0)) {
						response.writeHead(416, { "content-range": `bytes */${total}` });
						response.end();
						return;
					}
				} else {
					start = parseInt(match[1], 10);
					// Open-ended range `bytes=start-` mirrors the Pages Function: cap at 2 MiB.
					end = match[2]
						? Math.min(parseInt(match[2], 10), total - 1)
						: Math.min(start + OPEN_RANGE_CAP - 1, total - 1);
				}
				if (start > end || start >= total) {
					response.writeHead(416, { "content-range": `bytes */${total}` });
					response.end();
					return;
				}
				response.writeHead(206, {
					"content-type": type,
					"content-length": end - start + 1,
					"content-range": `bytes ${start}-${end}/${total}`,
					"accept-ranges": "bytes",
					"cache-control": "no-store",
				});
				if (request.method === "HEAD") {
					response.end();
					return;
				}
				createReadStream(filePath, { start, end }).pipe(response);
				return;
			}
			response.writeHead(416, { "content-range": `bytes */${total}` });
			response.end();
			return;
		}
		response.writeHead(200, {
			"content-type": type,
			"content-length": total,
			"accept-ranges": "bytes",
			"cache-control": "no-store",
		});
		if (request.method === "HEAD") {
			response.end();
			return;
		}
		createReadStream(filePath).pipe(response);
	});

	return new Promise((done, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			done({ server, origin: `http://127.0.0.1:${address.port}` });
		});
	});
}

/* ------------------------------------------------------------------------- */
/* Console / page error guard                                                 */
/* ------------------------------------------------------------------------- */

const ALLOWED_THIRD_PARTY = [
	"giscus.app",
	"api.injahow.cn",
	"api.github.com",
	// Only ever requested by the embedded giscus widget (GitHub auth frames /
	// missing-discussion help). Our own local code never loads from github.com.
	"github.com",
];
const THIRD_PARTY_FAILURE_TEXT =
	/Framing|frame-ancestors|Failed to load resource|net::ERR_|Content Security Policy/i;

function isAllowedThirdParty(url) {
	if (!url) return false;
	try {
		const host = new URL(url).hostname.toLowerCase();
		return ALLOWED_THIRD_PARTY.some((domain) => host === domain || host.endsWith(`.${domain}`));
	} catch {
		return false;
	}
}

const browserErrors = [];
const ignoredErrors = [];

function watchPage(target) {
	target.on("pageerror", (error) => {
		browserErrors.push({ kind: "pageerror", text: error?.stack || error?.message || String(error), url: "" });
		console.log(`  ! pageerror: ${error?.message || error}`);
	});
	target.on("console", (message) => {
		if (message.type() !== "error") return;
		const location = message.location()?.url || "";
		const text = message.text();
		if (isAllowedThirdParty(location)) {
			ignoredErrors.push({ text, url: location });
			return;
		}
		if (!location && ALLOWED_THIRD_PARTY.some((domain) => text.includes(domain)) && THIRD_PARTY_FAILURE_TEXT.test(text)) {
			ignoredErrors.push({ text, url: location });
			return;
		}
		browserErrors.push({ kind: "console", text, url: location });
		console.log(`  ! console error: ${text}${location ? ` @ ${location}` : ""}`);
	});
}

/* ------------------------------------------------------------------------- */
/* Font guardrail helpers                                                     */
/* ------------------------------------------------------------------------- */

function runFontGuardrail() {
	const result = spawnSync(process.execPath, [join("scripts", "check-fonts.mjs")], {
		cwd: ROOT,
		encoding: "utf8",
	});
	return {
		status: result.status,
		output: `${result.stdout || ""}${result.stderr || ""}`.trim(),
	};
}

const FORBIDDEN_FONT_PATTERNS = [
	["Geist", /geist/i],
	["Source Serif", /source\s+serif/i],
	["Noto Serif", /noto\s+serif/i],
	["Songti", /songti/i],
	["SimSun", /simsun/i],
	["Georgia", /georgia/i],
	["Cambria", /cambria/i],
	["Roboto", /roboto/i],
	["JetBrains", /jetbrains/i],
	["PingFang", /pingfang/i],
	["Hiragino", /hiragino/i],
	["Microsoft YaHei", /microsoft\s*yahei|yahei/i],
	["ui-serif", /\bui-serif\b/i],
	["ui-monospace", /\bui-monospace\b/i],
	["Menlo", /\bmenlo\b/i],
	["Monaco", /\bmonaco\b/i],
	["Consolas", /\bconsolas\b/i],
	["Liberation Mono", /liberation\s+mono/i],
	["Courier New", /courier\s+new/i],
	["Apple Color Emoji", /apple\s+color\s+emoji/i],
	["Segoe UI", /segoe\s+ui/i],
	["Times New Roman", /times\s+new\s+roman/i],
	["Kaiti", /kaiti/i],
	["Fangsong", /fangsong/i],
];

function forbiddenFontIn(family) {
	for (const [name, pattern] of FORBIDDEN_FONT_PATTERNS) {
		if (pattern.test(family)) return name;
	}
	return null;
}

/* ------------------------------------------------------------------------- */
/* Main                                                                       */
/* ------------------------------------------------------------------------- */

if (!existsSync(DIST)) {
	console.error(`dist/ not found at ${DIST}. Run "pnpm build" before prove-it.`);
	process.exit(1);
}

rmSync(SHOTS, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });

if (!existsSync(EDGE)) {
	console.error(`Microsoft Edge not found at ${EDGE}. Install Edge or adjust the EDGE constant.`);
	process.exit(1);
}

let serverHandle = null;
let browser = null;

function relativeDist() {
	return DIST.replace(ROOT + sep, "").replace(/\\/g, "/") + "/";
}

try {
	serverHandle = await startStaticServer();
	const { origin } = serverHandle;
	browser = await chromium.launch({ executablePath: EDGE, headless: true });
	const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
	await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
	page = await context.newPage();
	page.setDefaultTimeout(25_000);
	page.setDefaultNavigationTimeout(60_000);
	watchPage(page);
	console.log(
		`Serving ${relativeDist()} on ${origin} · Edge headless ${VIEWPORT.width}×${VIEWPORT.height}`,
	);

	/* ---------------- Check 1 — Font guardrail & negative proof ------------- */

	let guardrailProof = null;

	await runStep(1, "Font guardrail & negative proof", async () => {
		const baseline = runFontGuardrail();
		must("check-fonts.mjs 在正常代码上退出码为 0", baseline.status === 0, `exit ${baseline.status}`);

		let negative = null;
		try {
			writeFileSync(TEMP_BAD_CSS, TEMP_BAD_CSS_CONTENT, "utf8");
			must("临时违规文件已写入 src/styles/__tmp_bad_font_test.css", existsSync(TEMP_BAD_CSS));

			negative = runFontGuardrail();
			must(
				"负向测试：违规字体让 check-fonts.mjs 退出码 !== 0",
				negative.status !== 0,
				`exit ${negative.status}`,
			);
			expect(
				"负向测试报出了 Geist 违规",
				/Geist/.test(negative.output),
				negative.output.split(/\r?\n/).find((line) => /Geist/.test(line)) || "未在输出中找到 Geist",
			);
			expect(
				"负向测试报出了 Georgia 违规",
				/Georgia/.test(negative.output),
				negative.output.split(/\r?\n/).find((line) => /Georgia/.test(line)) || "未在输出中找到 Georgia",
			);
		} finally {
			if (existsSync(TEMP_BAD_CSS)) unlinkSync(TEMP_BAD_CSS);
		}

		must("临时违规文件已删除", !existsSync(TEMP_BAD_CSS));
		const restored = runFontGuardrail();
		must("删除违规文件后 check-fonts.mjs 退出码恢复为 0", restored.status === 0, `exit ${restored.status}`);

		guardrailProof = { baseline, negative, restored };

		// Visual proof of the negative test, rendered in the same browser.
		const row = (label, value, status) => `
			<div class="row">
				<span class="label">${label}</span>
				<span class="value">${escapeHtml(value)}</span>
				<span class="badge ${status}">${status === "ok" ? "PASS" : "CAUGHT"}</span>
			</div>`;

		await page.setContent(
			`<!doctype html><html><head><meta charset="utf-8"><title>font guardrail</title>
			<style>
				body { margin:0; padding:40px; background:#080808; color:#f4f3f1;
					font-family:"Segoe UI", system-ui, sans-serif; }
				h1 { font-size:26px; margin:0 0 6px; letter-spacing:-0.02em; }
				p.sub { margin:0 0 26px; color:#9a9995; font-size:13px; }
				.card { border:1px solid #262524; background:#100f0e; border-radius:12px; padding:22px 24px; max-width:980px; }
				.row { display:flex; align-items:center; gap:16px; padding:11px 0; border-bottom:1px dashed #232221; }
				.row:last-child { border-bottom:0; }
				.label { width:340px; color:#c9c7c2; font-size:13px; }
				.value { flex:1; font-family:"Consolas", monospace; font-size:12.5px; color:#8f8d88; }
				.badge { font-size:11px; letter-spacing:.08em; padding:3px 9px; border-radius:999px; font-weight:700; }
				.badge.ok { background:#15301c; color:#6fe08d; }
				.badge.caught { background:#3a1a1a; color:#ff8f8f; }
				pre { margin:18px 0 0; padding:16px; background:#0b0b0b; border:1px solid #232221;
					border-radius:8px; color:#ff9c9c; font-size:12px; overflow:hidden; white-space:pre-wrap; }
				.note { margin-top:18px; font-size:12px; color:#7f7d78; }
			</style></head><body>
			<h1>Font guardrail — negative proof</h1>
			<p class="sub">scripts/check-fonts.mjs · TikTok Sans + 方正黑体 only · temporary violation removed afterwards</p>
			<div class="card">
				${row("① clean tree — node scripts/check-fonts.mjs", `exit ${guardrailProof.baseline.status}`, "ok")}
				${row("② injected __tmp_bad_font_test.css (Geist, Georgia)", `exit ${guardrailProof.negative.status}`, "caught")}
				${row("③ temp file deleted — guardrail re-run", `exit ${guardrailProof.restored.status}`, "ok")}
				<pre>${escapeHtml(
					(guardrailProof.negative.output || "")
						.split(/\r?\n/)
						.filter((line) => /FAIL|forbidden|__tmp_bad_font_test/.test(line))
						.join("\n"),
				)}</pre>
			</div>
			<p class="note">A guardrail that has never failed is not a guardrail. This one failed on purpose, then passed again.</p>
			</body></html>`,
		);
		await screenshot("00-negative-font-guardrail.png");
	});

	/* ---------------- Check 2 — computed fonts & prose scaling ------------- */

	await runStep(2, "Computed fonts & blockquote/prose/math scaling", async () => {
		await page.goto(`${origin}/about/`, { waitUntil: "load" });
		await page.locator(".ah-prose blockquote").first().scrollIntoViewIfNeeded();

		const aboutFonts = await page.evaluate(() => {
			const read = (selector) => {
				const el = document.querySelector(selector);
				return el ? getComputedStyle(el).fontFamily : null;
			};
			return {
				body: getComputedStyle(document.body).fontFamily,
				h1: read("h1"),
				h2: read("h2"),
				p: read(".ah-prose p"),
				blockquote: read(".ah-prose blockquote"),
				button: read("button"),
				nav: read("nav"),
				footer: read("footer"),
			};
		});

		const expectLockedFonts = (pageLabel, fonts) => {
			for (const [name, family] of Object.entries(fonts)) {
				must(`${pageLabel} ${name} 有计算字体族`, Boolean(family), family || "null");
				expect(`${pageLabel} ${name} 使用 TikTok Sans`, family.includes("TikTokSans"), family);
				expect(`${pageLabel} ${name} 使用 方正黑体-简体`, family.includes("方正黑体-简体"), family);
				const forbidden = forbiddenFontIn(family);
				expect(
					`${pageLabel} ${name} 不含被禁字体`,
					forbidden === null,
					forbidden ? `found ${forbidden}: ${family}` : "clean",
				);
			}
		};

		expectLockedFonts("/about/", aboutFonts);

		await screenshot("01-about-blockquote-font.png");

		// Expressive Code blocks only exist on pages with fenced code, so prove
		// code/pre/h* and Expressive Code control buttons stay locked on a tutorial page as well.
		const CODE_PAGE = "/csv_to_xlsx/";
		await page.goto(`${origin}${CODE_PAGE}`, { waitUntil: "load" });
		await wait(300);
		const codeFonts = await page.evaluate(() => {
			const read = (selector) => {
				const el = document.querySelector(selector);
				return el ? getComputedStyle(el).fontFamily : null;
			};
			return {
				prose: {
					body: getComputedStyle(document.body).fontFamily,
					h1: read("h1"),
					h2: read("h2"),
					p: read(".ah-prose p"),
					blockquote: read(".ah-prose blockquote"),
					button: read("button"),
					nav: read("nav"),
					footer: read("footer"),
					copyBtn: read(".expressive-code .copy-btn"),
					collapseBtn: read(".expressive-code .collapse-toggle-btn"),
					fontSizeBtn: read(".font-size-btn"),
					tocToggle: read(".toc-toggle"),
					railAction: read(".rail-action"),
				},
				code: {
					code: read(".ah-prose pre code"),
					pre: read(".ah-prose pre"),
				},
			};
		});

		expectLockedFonts(CODE_PAGE, codeFonts.prose);
		for (const [name, family] of Object.entries(codeFonts.code)) {
			must(`${CODE_PAGE} ${name} 有计算字体族`, Boolean(family), family || "null");
			expect(`${CODE_PAGE} ${name} 使用 JetBrains Mono`, family.includes("JetBrains Mono"), family);
			expect(`${CODE_PAGE} ${name} 含方正黑体中文回退`, family.includes("方正黑体-简体"), family);
		}

		const POST = "/posts/2026-01-10_z-trans_parameter-derivation-method/";
		await page.goto(`${origin}${POST}`, { waitUntil: "load" });

		const measure = () =>
			page.evaluate(() => {
				const root = document.querySelector("#article-prose");
				const px = (selector) => {
					const el = root?.querySelector(selector);
					return el ? Number.parseFloat(getComputedStyle(el).fontSize) : null;
				};
				return {
					root: root ? Number.parseFloat(getComputedStyle(root).fontSize) : null,
					fontFamily: root ? getComputedStyle(root).fontFamily : null,
					p: px("p"),
					blockquote: px("blockquote:not(.admonition)"),
					h2: px("h2"),
					katex: px(".katex"),
					katexCount: root?.querySelectorAll(".katex").length ?? 0,
				};
			});

		const at16 = await measure();
		must("z-trans 文章存在 #article-prose p", at16.p !== null);
		must("z-trans 文章存在 markdown blockquote", at16.blockquote !== null);
		must("z-trans 文章存在 h2", at16.h2 !== null);
		must("z-trans 文章存在 KaTeX 公式", at16.katex !== null, `katexCount=${at16.katexCount}`);
		expect("KaTeX 公式数量 > 0", at16.katexCount > 0, `${at16.katexCount} 个`);
		expect("16px 基准字号生效", Math.abs(at16.root - 16) < 0.6, `${at16.root}px`);
		expect("blockquote 基准 ≈ 正文 16px", Math.abs(at16.blockquote - 16) < 0.6, `${at16.blockquote}px`);

		await page.locator("#article-prose blockquote:not(.admonition)").first().scrollIntoViewIfNeeded();
		await screenshot("02-ztrans-16px.png");

		for (let index = 0; index < 6; index++) {
			await page.locator('[data-font-step="1"]').click();
			await wait(60);
		}

		const fontValue = (await page.locator("#font-size-value").textContent())?.trim();
		must("点击 A+ 六次后字号读数变为 22", fontValue === "22", `读到 ${fontValue}`);

		const at22 = await measure();
		expect("22px 基准字号生效", Math.abs(at22.root - 22) < 0.6, `${at22.root}px`);
		expect("p22 >= 21px", at22.p >= 21, `${at22.p}px`);
		expect(
			"blockquote22 > blockquote16 * 1.25",
			at22.blockquote > at16.blockquote * 1.25,
			`${at16.blockquote}px → ${at22.blockquote}px`,
		);
		expect(
			"h2_22 > h2_16 * 1.2",
			at22.h2 > at16.h2 * 1.2,
			`${at16.h2}px → ${at22.h2}px`,
		);
		expect(
			"katex22 > katex16 * 1.2",
			at22.katex > at16.katex * 1.2,
			`${at16.katex}px → ${at22.katex}px`,
		);

		await page.locator("#article-prose blockquote:not(.admonition)").first().scrollIntoViewIfNeeded();
		await screenshot("03-ztrans-22px.png");

		await page.reload({ waitUntil: "load" });
		const stored = await page.evaluate(() => localStorage.getItem("asround_font_size"));
		const persisted = await measure();
		expect("刷新后 localStorage 记住 22px", stored === "22", `localStorage=${stored}`);
		expect("刷新后正文仍为 22px", Math.abs(persisted.root - 22) < 0.6, `${persisted.root}px`);

		await page.locator("[data-font-reset]").click();
		await wait(120);
		const reset = await measure();
		const resetValue = (await page.locator("#font-size-value").textContent())?.trim();
		expect("重置按钮读数回到 16", resetValue === "16", `读到 ${resetValue}`);
		expect("重置后正文字号回到 16px", Math.abs(reset.root - 16) < 0.6, `${reset.root}px`);

		// Dense math page — visual check that KaTeX actually renders.
		await page.goto(`${origin}/Normal-distribution-probability-density-function/`, { waitUntil: "load" });
		const displayCount = await page.locator("#article-prose .katex-display").count();
		must("概率密度文章存在 .katex-display 公式块", displayCount > 0, `${displayCount} 块`);
		await page.locator("#article-prose .katex-display").nth(Math.min(3, displayCount - 1)).scrollIntoViewIfNeeded();
		await wait(300);
		await screenshot("04-math-formulas.png");
	});

	/* ---------------- Check 3 — top search modal --------------------------- */

	let staSearchUrl = null;

	await runStep(3, "Top search modal (no shortcuts), case toggle & in-article locator", async () => {
		await page.goto(`${origin}/`, { waitUntil: "load" });
		await page.keyboard.press("Control+k");
		await wait(150);
		expect(
			"Control+K 不再唤起 #search-modal（已按要求删除搜索快捷键）",
			await page.evaluate(() => document.getElementById("search-modal")?.hasAttribute("open") !== true),
		);
		await page.keyboard.press("/");
		await wait(150);
		expect(
			"/ 键不再唤起 #search-modal",
			await page.evaluate(() => document.getElementById("search-modal")?.hasAttribute("open") !== true),
		);
		expect(
			"顶栏搜索按钮不含 <kbd> 快捷键提示",
			(await page.locator("#search-open-btn kbd").count()) === 0,
		);
		await page.locator("#search-open-btn").click();
		await page.waitForSelector("#search-modal[open]", { state: "attached" });
		must(
			"点击顶栏搜索按钮打开 #search-modal[open]",
			await page.evaluate(() => document.getElementById("search-modal")?.hasAttribute("open") === true),
		);

		await page.locator("#search-modal-input").fill("STA");
		await page.waitForFunction(
			() => document.querySelectorAll("#search-modal-results mark.search-match").length > 0,
			null,
			{ timeout: 30_000 },
		);
		await wait(200);

		const resultState = await page.evaluate(() => ({
			marks: document.querySelectorAll("#search-modal-results mark.search-match").length,
			hrefs: [...document.querySelectorAll("#search-modal-results .search-item")].map((el) =>
				el.getAttribute("href"),
			),
			markTexts: [...document.querySelectorAll("#search-modal-results mark.search-match")].map(
				(el) => el.textContent,
			),
		}));

		expect("搜索结果里存在 <mark class=search-match>", resultState.marks > 0, `${resultState.marks} 处`);
		const staHrefs = resultState.hrefs.filter((href) => (href || "").startsWith("/STA/"));
		expect("搜索结果包含 /STA/ 文章", staHrefs.length > 0, staHrefs[0] || "none");
		const uniqueSta = new Set(staHrefs.map((href) => (href || "").split("?")[0]));
		expect(
			"没有重复的 /STA/ 结果 URL",
			uniqueSta.size === staHrefs.length,
			`${staHrefs.length} 链接 / ${uniqueSta.size} 唯一`,
		);

		// The homepage post list must never be indexed, so / must not appear here.
		const homeHrefs = resultState.hrefs.filter((href) => {
			const raw = (href || "").split(/[?#]/)[0];
			if (!raw) return true;
			try {
				const pathname = new URL(raw, "https://asround.invalid").pathname.replace(/\/+$/, "");
				return pathname === "";
			} catch {
				return raw === "/";
			}
		});
		expect(
			"搜索结果不包含首页 /（首页文章列表不被 Pagefind 索引）",
			homeHrefs.length === 0,
			homeHrefs.length ? homeHrefs.join(", ") : "none",
		);
		expect(
			"大小写不敏感模式下高亮匹配 STA（忽略大小写）",
			resultState.markTexts.length > 0 &&
				resultState.markTexts.every((text) => text.toLowerCase() === "sta"),
			[...new Set(resultState.markTexts)].slice(0, 5).join(" | "),
		);

		await page.locator("#search-modal-case").click();
		await wait(350);
		const caseState = await page.evaluate(() => ({
			open: document.getElementById("search-modal")?.hasAttribute("open") === true,
			checked: document.getElementById("search-modal-case")?.checked === true,
			marks: document.querySelectorAll("#search-modal-results mark.search-match").length,
			markTexts: [...document.querySelectorAll("#search-modal-results mark.search-match")].map(
				(el) => el.textContent,
			),
		}));
		must("点击『匹配大小写』后搜索弹窗保持打开", caseState.open);
		expect("『匹配大小写』处于勾选状态", caseState.checked);
		expect("大小写模式下仍有高亮结果", caseState.marks > 0, `${caseState.marks} 处`);
		expect(
			"大小写模式下所有高亮都是字面量 STA",
			caseState.markTexts.length > 0 && caseState.markTexts.every((text) => text === "STA"),
			[...new Set(caseState.markTexts)].slice(0, 5).join(" | "),
		);

		await screenshot("05-search-modal-highlight.png");

		const staLink = page.locator('#search-modal-results .search-item[href^="/STA/"]').first();
		staSearchUrl = await staLink.getAttribute("href");
		must("找到 /STA/ 结果链接", Boolean(staSearchUrl), staSearchUrl || "none");
		await staLink.click();

		await page.waitForURL((url) => url.pathname === "/STA/" && url.searchParams.get("highlight") === "STA");
		const landed = new URL(page.url());
		expect("跳转到 /STA/ 文章", landed.pathname === "/STA/", landed.pathname);
		expect("URL 带 highlight=STA", landed.searchParams.get("highlight") === "STA");
		expect("URL 带 highlightCase=1", landed.searchParams.get("highlightCase") === "1");

		await page.waitForSelector(".article-search-navigation");
		await page.waitForFunction(
			() => document.querySelectorAll("#article-prose mark.article-search-match").length > 0,
			null,
			{ timeout: 20_000 },
		);

		const locatorState = await page.evaluate(() => {
			const panel = document.querySelector(".article-search-navigation");
			const status = panel?.querySelector('[role="status"]')?.textContent?.trim() ?? "";
			const marks = [...document.querySelectorAll("#article-prose mark.article-search-match")];
			return {
				panelInsideProse: Boolean(document.querySelector("#article-prose .article-search-navigation")),
				panelOnBody: Boolean(panel),
				status,
				marks: marks.length,
				allExact: marks.every((mark) => mark.textContent === "STA"),
				current: document.querySelectorAll("mark.article-search-current").length,
			};
		});

		must("正文里出现 .article-search-navigation", locatorState.panelOnBody);
		expect("正文里出现 mark.article-search-match", locatorState.marks > 0, `${locatorState.marks} 处`);
		expect(
			"大小写模式：正文高亮全部是字面量 STA",
			locatorState.allExact,
			locatorState.allExact ? "全部匹配" : "存在大小写不符的高亮",
		);
		const statusMatch = /^1\s*\/\s*(\d+)$/.exec(locatorState.status);
		must("状态文本显示 1 / N", Boolean(statusMatch), locatorState.status || "(空)");
		const total = Number(statusMatch[1]);
		expect("N >= 1", total >= 1, `N=${total}`);
		expect("首个命中已标记为 current", locatorState.current === 1, `${locatorState.current} 个`);

		if (total > 1) {
			await page.getByRole("button", { name: "下一个命中" }).click();
			await page.waitForFunction(
				() =>
					/^2\s*\/\s*\d+$/.test(
						document.querySelector(".article-search-navigation [role=status]")?.textContent?.trim() ||
							"",
					),
				null,
				{ timeout: 10_000 },
			);
			pass("点击『下一个命中』后计数前进到 2 / N");
		} else {
			pass("只有一个命中，跳过『下一个命中』（N=1）");
		}

		await screenshot("06-article-search-locator.png");

		await page.getByRole("button", { name: "关闭正文搜索高亮" }).click();
		await wait(150);
		const closed = await page.evaluate(() => ({
			marks: document.querySelectorAll("mark.article-search-match").length,
			panel: document.querySelectorAll(".article-search-navigation").length,
			url: window.location.href,
		}));
		expect("点击『关闭』后正文高亮清除", closed.marks === 0, `${closed.marks} 个残留`);
		expect("点击『关闭』后导航条移除", closed.panel === 0, `${closed.panel} 个残留`);
		expect("关闭后 URL 不再包含 highlight=", !closed.url.includes("highlight="), closed.url);

		// --- Item 318: Full-text search across long articles, reading excerpts & learning resources ---
		mkdirSync(SEARCH_FIX_SHOTS, { recursive: true });
		const realResources = await loadLearningResources({ rootDir: ROOT });
		const linalgResource = realResources.items.find((item) => item.title.includes("线性代数"));
		must("真实 resources.md 存在标题含「线性代数」的学习资源", Boolean(linalgResource));

		const openSearchAndQuery = async (query, { matchCase = false } = {}) => {
			if (await page.evaluate(() => document.getElementById("search-modal")?.hasAttribute("open") !== true)) {
				await page.locator("#search-open-btn").click();
				await page.waitForSelector("#search-modal[open]", { state: "attached" });
			}
			const isChecked = await page.locator("#search-modal-case").isChecked();
			if (isChecked !== matchCase) {
				await page.locator("#search-modal-case").click();
				await wait(120);
			}
			await page.locator("#search-modal-input").fill(query);
			await wait(380);
			return page.evaluate(() => {
				const items = [...document.querySelectorAll("#search-modal-results .search-item")];
				return items.map((el) => ({
					href: el.getAttribute("href") || "",
					badge: el.querySelector(".ah-badge")?.textContent?.trim() || "",
					meta: el.querySelector(".search-item-submeta")?.textContent?.trim() || "",
					title: el.querySelector(".search-item-title")?.textContent?.trim() || "",
					titleMarks: [...el.querySelectorAll(".search-item-title mark.search-match")].map((m) => m.textContent || ""),
					desc: el.querySelector(".search-item-desc")?.textContent?.trim() || "",
					descMarks: [...el.querySelectorAll(".search-item-desc mark.search-match")].map((m) => m.textContent || ""),
					allMarks: [...el.querySelectorAll("mark.search-match")].map((m) => m.textContent || ""),
				}));
			});
		};

		// 3a) Search「看到」: every card must have <mark>, long article《夏令营与预推免感想》must center around「看到」
		await page.goto(`${origin}/`, { waitUntil: "load" });
		const kandaoCards = await openSearchAndQuery("看到", { matchCase: false });
		must("搜「看到」返回多个结果卡片", kandaoCards.length >= 2, `${kandaoCards.length} 条`);
		expect(
			"搜「看到」每张结果卡片均包含「看到」的 <mark> 高亮（无误匹配或无高亮开头截断卡）",
			kandaoCards.every(
				(card) => card.allMarks.length > 0 && card.allMarks.every((text) => text === "看到"),
			),
			JSON.stringify(
				kandaoCards
					.filter((c) => c.allMarks.length === 0)
					.map((c) => ({ title: c.title, desc: c.desc.slice(0, 60) })),
			),
		);
		const summerCampCard = kandaoCards.find((card) => card.title.includes("夏令营与预推免感想"));
		must("搜「看到」命中长文《夏令营与预推免感想》", Boolean(summerCampCard));
		expect(
			"长文《夏令营与预推免感想》摘要居中截取在「看到」附近并高亮（不再停在文章开头声明）",
			summerCampCard.descMarks.includes("看到") &&
				!summerCampCard.desc.includes("听一位朋友说梦话"),
			summerCampCard.desc,
		);
		const kandaoShot = await screenshot("06a-search-kandao.png");
		copyFileSync(kandaoShot, join(SEARCH_FIX_SHOTS, "search-kandao.png"));

		// Click into 《夏令营与预推免感想》 and verify in-article locator highlights & scrolls to 「看到」
		await page.locator('#search-modal-results .search-item', { hasText: "夏令营与预推免感想" }).first().click();
		await page.waitForURL((url) => url.searchParams.get("highlight") === "看到");
		await page.waitForSelector(".article-search-navigation");
		await page.waitForFunction(
			() => document.querySelectorAll("#article-prose mark.article-search-match").length > 0,
			null,
			{ timeout: 15_000 },
		);
		await wait(350);
		const summerInArticle = await page.evaluate(() => {
			const marks = [...document.querySelectorAll("#article-prose mark.article-search-match")];
			const current = document.querySelector("#article-prose mark.article-search-current");
			const rect = current?.getBoundingClientRect();
			return {
				count: marks.length,
				allKandao: marks.every((m) => m.textContent === "看到"),
				scrollY: Math.round(window.scrollY),
				inViewport: Boolean(rect && rect.top >= -40 && rect.bottom <= window.innerHeight + 40),
			};
		});
		expect(
			"点击《夏令营与预推免感想》进入长文后高亮全部「看到」并自动滚动到后半段命中位置",
			summerInArticle.count >= 3 && summerInArticle.allKandao && summerInArticle.scrollY > 500 && summerInArticle.inViewport,
			JSON.stringify(summerInArticle),
		);

		// 3b) Search `I'll`: matches curly-quote `I’ll` excerpt item directly (no MATCH / filter bar noise)
		await page.goto(`${origin}/excerpts/?book=${encodeURIComponent("窥山")}`, { waitUntil: "load" });
		await page.waitForSelector("[data-excerpt-card]:not([hidden])");
		const illCards = await openSearchAndQuery("I'll", { matchCase: false });
		must("搜 I'll 直接命中读书摘录条目", illCards.length >= 1, `${illCards.length} 条`);
		const illExcerptCard = illCards.find((card) => card.href.startsWith("/excerpts/") && card.href.includes("#excerpt-"));
		must("搜 I'll 命中带 /excerpts/#excerpt-... 锚点的独立摘录卡片", Boolean(illExcerptCard), JSON.stringify(illCards));
		expect(
			"搜 I'll 卡片徽标为『读书摘录』（无整页 MATCH 兜底与顶部筛选栏噪声）且高亮弯引号 I’ll",
			illExcerptCard.badge === "读书摘录" &&
				!illCards.some((card) => card.badge === "MATCH" || card.desc.includes("条摘录")) &&
				illExcerptCard.descMarks.some((m) => /^i['‘’ʼ＇]ll$/i.test(m)),
			JSON.stringify(illExcerptCard),
		);
		const illShot = await screenshot("06b-search-ill.png");
		copyFileSync(illShot, join(SEARCH_FIX_SHOTS, "search-ill.png"));

		// Verify case toggle still works with quote normalization: lowercase i'll + matchCase -> 0 hits; I'll + matchCase -> >=1 hit
		const lowerCaseCards = await openSearchAndQuery("i'll", { matchCase: true });
		expect(
			"开启『匹配大小写』后搜小写 i'll 不误匹配大写 I’ll",
			!lowerCaseCards.some((card) => card.href.startsWith("/excerpts/")),
			`${lowerCaseCards.length} 条`,
		);
		const exactCaseCards = await openSearchAndQuery("I'll", { matchCase: true });
		expect(
			"开启『匹配大小写』后搜大写 I'll 仍能命中弯引号 I’ll 摘录",
			exactCaseCards.some((card) => card.href.startsWith("/excerpts/") && card.href.includes("#excerpt-")),
			`${exactCaseCards.length} 条`,
		);

		// Click the excerpt card while currently filtered on 《窥山》 -> must reset filter to 全部 and highlight target
		await page.locator('#search-modal-results .search-item[href*="#excerpt-"]').first().click();
		await page.waitForFunction(
			() =>
				window.location.pathname === "/excerpts/" &&
				window.location.hash.startsWith("#excerpt-") &&
				document.querySelectorAll("#excerpts-list mark.article-search-match").length > 0,
			null,
			{ timeout: 15_000 },
		);
		await wait(350);
		const excerptLanded = await page.evaluate(() => {
			const hashId = decodeURIComponent(window.location.hash.slice(1));
			const target = document.getElementById(hashId);
			const rect = target?.getBoundingClientRect();
			const allPillActive = document.querySelector('[data-book-filter=""]')?.classList.contains("is-active") ?? false;
			const marksInTarget = target
				? [...target.querySelectorAll("mark.article-search-match")].map((m) => m.textContent || "")
				: [];
			return {
				hashId,
				found: Boolean(target),
				visible: Boolean(target && !target.hidden),
				hasTargetClass: Boolean(target?.classList.contains("is-search-target")),
				allPillActive,
				marksInTarget,
				inViewport: Boolean(rect && rect.top < window.innerHeight && rect.bottom > 0),
			};
		});
		expect(
			"点击摘录结果从他书筛选态切回『全部』、滚到目标摘录并高亮 I’ll",
			excerptLanded.found &&
				excerptLanded.visible &&
				excerptLanded.hasTargetClass &&
				excerptLanded.allPillActive &&
				excerptLanded.marksInTarget.some((m) => /^I['‘’ʼ＇]ll$/.test(m)) &&
				excerptLanded.inViewport,
			JSON.stringify(excerptLanded),
		);

		// 3c) Search「线性代数」: hits learning resource directly, highlights title & note, no filter-bar noise
		await page.goto(`${origin}/`, { waitUntil: "load" });
		const linalgCards = await openSearchAndQuery("线性代数", { matchCase: false });
		must("搜「线性代数」返回结果", linalgCards.length >= 1, `${linalgCards.length} 条`);
		const linalgCard = linalgCards.find(
			(card) => card.href.startsWith("/resources/") && card.href.includes("#resource-"),
		);
		must("搜「线性代数」直接命中带 /resources/#resource-... 锚点的学习分享条目", Boolean(linalgCard), JSON.stringify(linalgCards));
		expect(
			`搜「线性代数」命中『${linalgResource.title}』、徽标为『学习分享』、高亮标题与简介且无顶部筛选栏噪声`,
			linalgCard.badge === "学习分享" &&
				linalgCard.title === linalgResource.title &&
				linalgCard.titleMarks.includes("线性代数") &&
				(!linalgResource.note.includes("线性代数") || linalgCard.descMarks.includes("线性代数")) &&
				!linalgCards.some((card) => card.badge === "MATCH" || (card.href.startsWith("/resources/") && !card.href.includes("#resource-"))),
			JSON.stringify(linalgCard),
		);
		const linalgShot = await screenshot("06c-search-linalg.png");
		copyFileSync(linalgShot, join(SEARCH_FIX_SHOTS, "search-linalg.png"));

		await page.locator('#search-modal-results .search-item[href*="#resource-"]').first().click();
		await page.waitForFunction(
			() =>
				window.location.pathname === "/resources/" &&
				window.location.hash.startsWith("#resource-") &&
				document.querySelectorAll("#resources-list mark.article-search-match").length > 0,
			null,
			{ timeout: 15_000 },
		);
		await wait(350);
		const resourceLanded = await page.evaluate(() => {
			const hashId = decodeURIComponent(window.location.hash.slice(1));
			const target = document.getElementById(hashId);
			const rect = target?.getBoundingClientRect();
			const marksInTarget = target
				? [...target.querySelectorAll("mark.article-search-match")].map((m) => m.textContent || "")
				: [];
			return {
				hashId,
				found: Boolean(target),
				visible: Boolean(target && !target.hidden),
				hasTargetClass: Boolean(target?.classList.contains("is-search-target")),
				marksInTarget,
				inViewport: Boolean(rect && rect.top < window.innerHeight && rect.bottom > 0),
			};
		});
		expect(
			"点击学习分享结果跳至 /resources/#resource-... 并高亮目标卡片与「线性代数」",
			resourceLanded.found &&
				resourceLanded.visible &&
				resourceLanded.hasTargetClass &&
				resourceLanded.marksInTarget.includes("线性代数") &&
				resourceLanded.inViewport,
			JSON.stringify(resourceLanded),
		);
	});

	await runStep("3d", "Rendered search regressions: archive and Pagefind-enabled modal", async () => {
		await page.goto(`${origin}/archive/`, { waitUntil: "load" });
		for (const [url, queries] of searchCases) {
			const row = page.locator(`.archive-item[data-url="${url}"]`);
			for (const term of queries) {
				await page.locator("#archive-q").fill(term);
				const marks = await row.locator(".item-excerpt mark.search-match:visible").allTextContents();
				expect(`归档 ${url} 命中并高亮 ${term}`, marks.includes(term), JSON.stringify(marks));
				if (term === "700X") await screenshot("06d-archive-substring.png");
			}
		}
		await page.goto(`${origin}/`, { waitUntil: "load" });
		await page.locator("#search-open-btn").click();
		const pagefindReady = await page.evaluate(async () => {
			const pf = await import("/pagefind/pagefind.js");
			return (await pf.search("9700X")).results.length > 0;
		});
		must("Pagefind 真实索引已加载且返回结果", pagefindReady);
		for (const [term, url] of [["700X", "/Personal-computer/"], ["裕量减少", "/STA/"], ["Ctrl+Shift+P", "/print-Edge/"], ["读书摘录", "/excerpts/"]]) {
			await page.locator("#search-modal-input").fill(term);
			await page.waitForFunction(q => {
				const result = document.querySelector("#search-modal-results .search-item");
				return (result && new URL(result.href).searchParams.get("highlight") === q) ||
					document.querySelector("#search-modal-results .search-empty")?.textContent.includes(q);
			}, term, { timeout: 5000 });
			const results = page.locator("#search-modal-results .search-item");
			const cards = await results.evaluateAll(items => items.map(item => ({
				path: item.pathname,
				marks: [...item.querySelectorAll("mark.search-match")].map(mark => mark.textContent),
			})));
			expect(`弹窗 ${term} 命中 ${url} 且每张卡有对应高亮`,
				cards.some(card => card.path === url) && cards.every(card => card.marks.includes(term)), `${cards.length} 条`);
			if (term === "读书摘录") {
				expect("摘录分类徽标高亮", await results.locator(".ah-badge mark.search-match").count() > 0);
				await screenshot("06e-modal-category.png");
			}
		}
		await page.keyboard.press("Escape");
	});

	/* ---------------- Check 4 — archive search & category tags ------------- */

	await runStep(4, "Archive highlight, case toggle & category tag narrowing", async () => {
		await page.goto(`${origin}/archive/?q=STA`, { waitUntil: "load" });
		await page.waitForFunction(
			() => document.querySelectorAll(".archive-item:not([hidden]) mark.search-match").length > 0,
			null,
			{ timeout: 20_000 },
		);

		const readArchive = () =>
			page.evaluate(() => {
				const rows = [...document.querySelectorAll("#archive-groups .archive-item")];
				const visible = rows.filter((row) => !row.hidden);
				const haystack = (row) =>
					`${row.dataset.title || ""} ${row.dataset.desc || ""} ${row.dataset.tags || ""} ${row.dataset.search || ""}`;
				return {
					total: rows.length,
					visible: visible.length,
					barHidden: document.getElementById("archive-active-bar")?.hidden ?? null,
					barText: document.getElementById("archive-active-chips")?.textContent?.trim() ?? "",
					marksInVisible: visible.reduce(
						(sum, row) => sum + row.querySelectorAll("mark.search-match").length,
						0,
					),
					visibleHaystacks: visible.map(haystack),
				};
			});

		const before = await readArchive();
		expect(
			"归档可见条目里有 <mark class=search-match>",
			before.marksInVisible > 0,
			`${before.marksInVisible} 处高亮`,
		);
		expect("归档可见条目数 > 0", before.visible > 0, `${before.visible} / ${before.total}`);
		await screenshot("07-archive-highlight.png");

		await page.locator("#archive-case").click();
		await wait(250);
		const afterCase = await readArchive();
		expect(
			"打开『匹配大小写』后所有可见条目都含字面量 STA",
			afterCase.visible > 0 && afterCase.visibleHaystacks.every((text) => text.includes("STA")),
			`${afterCase.visible} 条可见`,
		);
		expect(
			"大小写筛选后可见数量合理收窄",
			afterCase.visible >= 1 && afterCase.visible <= before.visible,
			`${before.visible} → ${afterCase.visible}`,
		);
		expect(
			"结果计数条 `${visible} / ${total} 篇文章` 同步更新",
			!afterCase.barHidden &&
				afterCase.barText.includes(`${afterCase.visible} / ${afterCase.total} 篇文章`),
			afterCase.barText,
		);

		// Back to case-insensitive, then clear the keyword.
		await page.locator("#archive-case").click();
		await page.locator("#archive-q").fill("");
		await wait(250);

		await page.locator('.category-pill[data-category="Learning Resource Sharing"]').click();
		await wait(250);
		if (await page.locator("#archive-tag-panel").evaluate((el) => el.hasAttribute("hidden"))) {
			await page.locator("#archive-tag-toggle").click();
			await wait(150);
		}

		const narrowing = await page.evaluate(() => {
			const rows = [...document.querySelectorAll("#archive-groups .archive-item")];
			const category = "Learning Resource Sharing";
			const inCategory = rows.filter((row) => row.dataset.category === category);
			const expectedTags = new Set();
			for (const row of inCategory) {
				for (const tag of (row.dataset.tags || "").split("|").filter(Boolean)) expectedTags.add(tag);
			}
			const filterPills = [...document.querySelectorAll("#archive-tag-panel .tag-pill")];
			const visibleTags = filterPills.filter((pill) => !pill.hidden).map((pill) => pill.dataset.tag || "");
			const categoryPills = [...document.querySelectorAll(".category-pill")];
			const activePill = categoryPills.find((pill) => pill.dataset.category === category);
			return {
				visible: rows.filter((row) => !row.hidden).length,
				categoryTotal: inCategory.length,
				expectedTags: [...expectedTags].sort(),
				visibleTags: visibleTags.slice().sort(),
				totalFilterPills: filterPills.length,
				categoryPillsVisible: categoryPills.every(
					(pill) => !pill.hidden && (pill.offsetParent !== null || getComputedStyle(pill).display !== "none"),
				),
				activePillLabel: activePill?.textContent?.trim() ?? "",
				active: activePill?.classList.contains("is-active") ?? false,
			};
		});

		expect("『学习资料』分类被选中", narrowing.active, narrowing.activePillLabel);
		expect(
			"可见条目数等于该分类文章数",
			narrowing.visible === narrowing.categoryTotal,
			`${narrowing.visible} / ${narrowing.categoryTotal}`,
		);
		expect(
			"分类筛选后所有分类标签仍全部可见",
			narrowing.categoryPillsVisible,
			`${narrowing.totalFilterPills} 个标签胶囊`,
		);
		expect(
			"标签胶囊只剩『学习资料』里真实存在的标签",
			JSON.stringify(narrowing.visibleTags) === JSON.stringify(narrowing.expectedTags),
			`可见 ${narrowing.visibleTags.length} / 全部 ${narrowing.totalFilterPills}：${narrowing.visibleTags.join(", ") || "（无）"}`,
		);
		expect(
			"标签胶囊确实被收窄（少于全部）",
			narrowing.visibleTags.length < narrowing.totalFilterPills,
			`${narrowing.visibleTags.length} < ${narrowing.totalFilterPills}`,
		);

		await screenshot("13-archive-tag-narrowing.png");

		/* --- Header nav mutual exclusion (Issue #11) ---------------------- */
		const errorsBeforeNav = browserErrors.length;
		const navState = () =>
			page.evaluate(() => {
				const items = [...document.querySelectorAll(".nav-list a.nav-pill[href]")].map((a) => ({
					label: (a.textContent || "").trim(),
					href: a.getAttribute("href") || "",
					active: a.classList.contains("active"),
				}));
				const pick = (label) => items.find((item) => item.label === label);
				return {
					archive: pick("归档")?.active ?? null,
					course: pick("课程资料")?.active ?? null,
					activeLabels: items.filter((item) => item.active).map((item) => item.label),
					search: window.location.search,
					viewport: `${window.innerWidth}x${window.innerHeight}`,
				};
			});

		const navShotsDir = "C:/Users/Asround/AppData/Local/Temp/site-tweaks-202612";
		mkdirSync(navShotsDir, { recursive: true });

		await page.goto(`${origin}/archive/?category=Learning%20Resource%20Sharing`, {
			waitUntil: "load",
		});
		await page.waitForFunction(
			() =>
				document
					.querySelector('.nav-list a.nav-pill[href*="category="]')
					?.classList.contains("active") === true,
			null,
			{ timeout: 15_000 },
		);
		await wait(200);

		const courseNav = await navState();
		expect(
			"?category=Learning%20Resource%20Sharing 下顶栏『课程资料』带 .active",
			courseNav.course === true,
			JSON.stringify(courseNav),
		);
		expect(
			"同路径『归档』同时取消 .active（互斥）",
			courseNav.archive === false &&
				courseNav.activeLabels.join(",") === "课程资料",
			`active=[${courseNav.activeLabels.join(", ")}]`,
		);
		const courseNavShot = await screenshot("37-nav-course-active.png");
		copyFileSync(courseNavShot, join(navShotsDir, "issue11-course-active.png"));

		await page.locator('.category-pill[data-category=""]').click();
		await page.waitForFunction(() => !/category=/.test(window.location.search), null, {
			timeout: 10_000,
		});
		await wait(200);
		const allNav = await navState();
		expect(
			"点击『全部』后顶栏立刻变为『归档』带 .active",
			allNav.archive === true && allNav.course === false,
			JSON.stringify(allNav),
		);
		expect(
			"点击『全部』后『课程资料』不再高亮",
			allNav.activeLabels.join(",") === "归档",
			`active=[${allNav.activeLabels.join(", ")}]`,
		);
		const archiveNavShot = await screenshot("38-nav-archive-active.png");
		copyFileSync(archiveNavShot, join(navShotsDir, "issue11-archive-active.png"));

		await page.locator('.category-pill[data-category="Learning Resource Sharing"]').click();
		await page.waitForFunction(
			() => /category=Learning\+Resource\+Sharing/.test(window.location.search),
			null,
			{ timeout: 10_000 },
		);
		await wait(200);
		const plusNav = await navState();
		expect(
			"点击『学习资料』后 URL 变为 + 编码",
			plusNav.search.includes("category=Learning+Resource+Sharing"),
			plusNav.search,
		);
		expect(
			"+ 编码与 %20 等价，顶栏立刻恢复『课程资料』高亮",
			plusNav.course === true && plusNav.archive === false,
			JSON.stringify(plusNav),
		);
		expect(
			"顶栏高亮联动全程 0 pageerror / 0 本地 console error",
			browserErrors.length === errorsBeforeNav,
			browserErrors
				.slice(errorsBeforeNav)
				.map((item) => item.text.slice(0, 120))
				.join(" | "),
		);
	});

	/* ---------------- Check 5 — share poster / print / chapter / TOC ------- */

	await runStep(5, "Share poster, print, chapter copy, TOC & image recovery", async () => {
		await page.goto(`${origin}/STA/`, { waitUntil: "load" });

		const trigger = page.locator("[data-share-article-trigger]").first();
		must("右侧操作区存在分享海报触发按钮", (await trigger.count()) > 0);
		await trigger.click();
		await page.waitForSelector("#article-share-dialog[open]");
		await page.waitForFunction(
			() => {
				const img = document.getElementById("share-poster-img");
				return (
					Boolean(img) &&
					!img.hidden &&
					(img.src || "").startsWith("data:image/png") &&
					img.naturalWidth > 400 &&
					img.naturalHeight > 400
				);
			},
			null,
			{ timeout: 45_000 },
		);

		const poster = await page.evaluate(() => {
			const img = document.getElementById("share-poster-img");
			const dialog = document.getElementById("article-share-dialog");
			return {
				open: dialog?.hasAttribute("open") === true,
				isPngDataUrl: (img?.src || "").startsWith("data:image/png"),
				width: img?.naturalWidth ?? 0,
				height: img?.naturalHeight ?? 0,
			};
		});
		expect("分享弹窗打开", poster.open);
		expect("海报是 data:image/png", poster.isPngDataUrl);
		expect(
			"海报尺寸大于 400×400",
			poster.width > 400 && poster.height > 400,
			`${poster.width}×${poster.height}`,
		);
		await screenshot("08-share-poster-modal.png");

		await page.keyboard.press("Escape");
		await page.waitForFunction(
			() => document.getElementById("article-share-dialog")?.hasAttribute("open") === false,
			null,
			{ timeout: 10_000 },
		);
		const focusState = await page.evaluate(() => ({
			open: document.getElementById("article-share-dialog")?.hasAttribute("open") === true,
			onTrigger: document.activeElement?.hasAttribute("data-share-article-trigger") ?? false,
			activeTag: document.activeElement?.tagName ?? "",
			activeText: (document.activeElement?.textContent || "").trim().slice(0, 24),
		}));
		expect("Escape 关闭分享弹窗", !focusState.open);
		expect(
			"焦点回到分享触发按钮",
			focusState.onTrigger,
			`${focusState.activeTag} ${focusState.activeText}`,
		);

		// Print / PDF prep. window.print is stubbed so headless never blocks.
		const printButton = page.locator("[data-print-article]").first();
		must("存在打印/PDF 按钮", (await printButton.count()) > 0);
		await page.evaluate(() => {
			window.__printed = false;
			window.print = () => {
				window.__printed = true;
			};
		});
		await printButton.click();
		await page.waitForFunction(() => window.__printed === true, null, { timeout: 45_000 });
		await wait(250);
		const printState = await page.evaluate(() => ({
			printed: window.__printed === true,
			disabled: document.querySelector("[data-print-article]")?.disabled ?? null,
			busy: document.querySelector("[data-print-article]")?.getAttribute("aria-busy") ?? null,
			notice: document.querySelectorAll(".article-print-notice").length,
		}));
		expect("点击打印按钮调用 window.print()", printState.printed);
		expect("打印结束后按钮恢复可用", printState.disabled === false, `disabled=${printState.disabled}`);
		expect("打印结束后清理 aria-busy", printState.busy === null, `aria-busy=${printState.busy}`);
		expect("打印未出现图片未就绪告警", printState.notice === 0, `${printState.notice} 个告警`);

		await page.emulateMedia({ media: "print" });
		await wait(400);
		await screenshot("09-sta-print-preview.png");
		await page.emulateMedia({ media: "screen" });

		// Chapter permalinks. (The very first heading in prose is a hidden
		// print duplicate, so use a real visible h2.)
		await page.waitForFunction(
			() => document.querySelectorAll("#article-prose h2 .chapter-copy").length > 0,
			null,
			{ timeout: 15_000 },
		);
		const chapterCount = await page.locator("#article-prose .chapter-copy").count();
		expect("正文标题上生成了 .chapter-copy 按钮", chapterCount > 0, `${chapterCount} 个`);
		const firstChapter = page.locator("#article-prose h2 .chapter-copy").first();
		await firstChapter.scrollIntoViewIfNeeded();
		await firstChapter.click();
		await page.waitForFunction(
			() => document.querySelector("#article-prose h2 .chapter-copy")?.dataset.state === "copied",
			null,
			{ timeout: 10_000 },
		);
		expect(
			"点击章节链接按钮后状态为 copied",
			(await firstChapter.getAttribute("data-state")) === "copied",
		);

		// TOC.
		const tocToggle = page.locator("#toc-toggle");
		must("存在目录『全部展开』开关", (await tocToggle.count()) === 1);
		const hiddenBefore = await page.locator("#desktop-toc-list .toc-item.is-branch-hidden").count();
		await tocToggle.click();
		await wait(200);
		const tocState = await page.evaluate(() => ({
			label: document.getElementById("toc-toggle")?.textContent?.trim() ?? "",
			pressed: document.getElementById("toc-toggle")?.getAttribute("aria-pressed") ?? "",
			hidden: document.querySelectorAll("#desktop-toc-list .toc-item.is-branch-hidden").length,
		}));
		expect("点击后目录开关显示『自动跟随』", tocState.label === "自动跟随", tocState.label);
		expect("目录开关 aria-pressed=true", tocState.pressed === "true");
		expect(
			"全部展开后隐藏层级减少",
			tocState.hidden <= hiddenBefore,
			`${hiddenBefore} → ${tocState.hidden}`,
		);

		const tocLink = page.locator("#desktop-toc-list a[data-toc-slug]").first();
		const slug = await tocLink.getAttribute("data-toc-slug");
		must("存在目录链接", Boolean(slug), slug || "none");
		await tocLink.click();
		await page.waitForFunction(
			(expected) => decodeURIComponent(window.location.hash) === `#${expected}`,
			slug,
			{ timeout: 10_000 },
		);
		const hash = await page.evaluate(() => decodeURIComponent(window.location.hash));
		expect("点击目录链接更新 location.hash", hash === `#${slug}`, hash);

		// Inline image recovery.
		await page.evaluate(() => {
			const root = document.getElementById("article-prose");
			const img = document.createElement("img");
			img.src = "/__prove-it/broken-image.png";
			img.alt = "prove-it broken image";
			root.append(img);
		});
		await page.waitForSelector("#article-prose .image-recovery-panel", { timeout: 15_000 });
		const recovery = await page.evaluate(() => {
			const panel = document.querySelector("#article-prose .image-recovery-panel");
			const retry = panel?.querySelector("button");
			const link = panel?.querySelector("a");
			return {
				panel: Boolean(panel),
				retryText: retry?.textContent?.trim() ?? "",
				linkText: link?.textContent?.trim() ?? "",
				linkHref: link?.getAttribute("href") ?? "",
			};
		});
		expect("坏图触发 .image-recovery-panel", recovery.panel);
		expect("恢复面板有『重试』按钮", recovery.retryText === "重试", recovery.retryText);
		expect("恢复面板有『查看原图』链接", recovery.linkText === "查看原图", recovery.linkText);
		expect(
			"『查看原图』指向原图 http 地址",
			recovery.linkHref.startsWith("http"),
			recovery.linkHref,
		);
		await page.locator("#article-prose .image-recovery-panel").scrollIntoViewIfNeeded();
		await screenshot("14-image-recovery.png");
	});

	/* ---------------- Check 6 — home / album layouts / 404 ----------------- */

	await runStep(6, "Homepage, adaptive albums & 404 recovery", async () => {
		await page.goto(`${origin}/`, { waitUntil: "load" });
		// Let the hero banner paint (slide image decode) and the typewriter show text
		// before the final home screenshot, otherwise the band looks empty.
		await page
			.waitForFunction(
				() => {
					const text = document.getElementById("hero-type-text");
					const slide = document.querySelector(".hero-slide.active");
					return (
						Boolean(text && text.textContent.trim().length > 0) &&
						Boolean(slide instanceof HTMLImageElement && slide.complete && slide.naturalWidth > 0)
					);
				},
				null,
				{ timeout: 10_000 },
			)
			.catch(() => {});
		await wait(600);
		await page.evaluate(() => window.scrollTo(0, 0));
		await screenshot("10-home-final.png");

		await page.goto(`${origin}/albums/GameGallery_DeathStranding2/`, { waitUntil: "load" });
		await page.waitForSelector(".photos-grid");
		expect(
			"DeathStranding2 相册使用统一网格 .photos-grid.is-uniform",
			(await page.locator(".photos-grid.is-uniform").count()) === 1,
		);
		await page.locator(".photos-grid").scrollIntoViewIfNeeded();
		await wait(400);
		await screenshot("11-album-uniform.png");

		await page.goto(`${origin}/albums/SCU-Album/`, { waitUntil: "load" });
		await page.waitForSelector(".photos-grid");
		expect(
			"SCU-Album 相册使用瀑布流 .photos-grid.is-masonry",
			(await page.locator(".photos-grid.is-masonry").count()) === 1,
		);
		await page.locator(".photos-grid").scrollIntoViewIfNeeded();
		await wait(400);
		await screenshot("12-album-masonry.png");

		await page.goto(`${origin}/404.html`, { waitUntil: "load" });
		const recoveryLink = page.locator('a[href="/archive/?focus=search"]');
		must("404 页面有『在归档中搜索』链接", (await recoveryLink.count()) > 0);
		await screenshot("15-404-recovery.png");
		await recoveryLink.click();
		await page.waitForURL((url) => url.pathname === "/archive/" && url.search === "?focus=search");
		const landed = new URL(page.url());
		expect("404 链接跳到 /archive/", landed.pathname === "/archive/", landed.pathname);
		expect("URL 查询为 ?focus=search", landed.search === "?focus=search", landed.search);
		await page.waitForFunction(() => document.activeElement?.id === "archive-q", null, {
			timeout: 15_000,
		});
		expect(
			"归档搜索框自动获得焦点",
			(await page.evaluate(() => document.activeElement?.id)) === "archive-q",
		);
	});

	/* ---------------- Check 7 — new features E2E -------------------------- */

	await runStep(7, "New features: dual hero, 2-col grid, header/mobile, SPA music, wide article/TOC/CC/code/Fancybox/Giscus/albums/Atom", async () => {
		// 1) Centered full-width Hero (no debug toggle, proper letter spacing) + square avatar + bio cursor stops
		await page.goto(`${origin}/`, { waitUntil: "load" });
		await wait(1600);
		const heroCheck = await page.evaluate(() => {
			const hero = document.querySelector("[data-hero]");
			const title = document.querySelector(".hero-title");
			const sub = document.querySelector(".hero-type");
			const avatar = document.querySelector(".profile-avatar");
			const cursor = document.querySelector(".profile-bio-cursor");
			const bio = (document.getElementById("profile-bio-type")?.textContent || "").trim();
			const tr = title?.getBoundingClientRect();
			const sr = sub?.getBoundingClientRect();
			const ar = avatar?.getBoundingClientRect();
			return {
				mode: hero?.getAttribute("data-hero-mode"),
				hasDebugBtn: Boolean(document.getElementById("hero-mode-debug-toggle")),
				titleLs: title ? parseFloat(getComputedStyle(title).letterSpacing) || 0 : 0,
				gapY: tr && sr ? Math.round(sr.top - tr.bottom) : 0,
				avatarW: ar ? Math.round(ar.width) : 0,
				avatarH: ar ? Math.round(ar.height) : 0,
				bio,
				cursorDone: Boolean(cursor && (cursor.classList.contains("is-done") || getComputedStyle(cursor).display === "none")),
			};
		});
		expect("首页锁定为通栏居中 Hero 且已移除临时调试按钮", heroCheck.mode === "full-center" && !heroCheck.hasDebugBtn, JSON.stringify(heroCheck));
		expect("居中 Hero 标题字距与间距舒展（letter-spacing >= 0, gap >= 16px）", heroCheck.titleLs >= 0 && heroCheck.gapY >= 16, `ls=${heroCheck.titleLs}, gap=${heroCheck.gapY}px`);
		expect("侧栏头像为 1:1 方形（与原项目一致）", heroCheck.avatarW > 120 && Math.abs(heroCheck.avatarW - heroCheck.avatarH) <= 2, `${heroCheck.avatarW}x${heroCheck.avatarH}`);
		expect("侧栏简介打字机打完后隐藏闪烁光标", heroCheck.bio.length >= 10 && heroCheck.cursorDone, `${heroCheck.bio} | done=${heroCheck.cursorDone}`);
		await screenshot("16-hero-centered-square-avatar.png");

		const pdfCover = page.locator('[data-post-url="/PDF-decrypt/"] .post-cover-img');
		await pdfCover.scrollIntoViewIfNeeded();
		const pdfSize = await pdfCover.evaluate(async (img) => {
			await img.decode();
			return { width: img.naturalWidth, height: img.naturalHeight };
		});
		expect("V-1: 首页 PDF-decrypt 封面保留原始宽幅比例 (> 2.2)",
			pdfSize.height > 0 && pdfSize.width / pdfSize.height > 2.2, `${pdfSize.width}×${pdfSize.height}`);
		await wait(300);
		await screenshot("17-home-pdf-list.png");

		// 2-col grid: sharp images + no-cover title showcase + clickable cover link
		await page.locator("#post-layout-toggle").click();
		await wait(400);
		const gridInfo = await page.evaluate(() => {
			const imgs = [...document.querySelectorAll(".post-list.is-grid .post-cover img")];
			const maxNatW = imgs.reduce((m, i) => Math.max(m, i.naturalWidth || 0), 0);
			const placeholderLink = document.querySelector(".post-list.is-grid a.post-cover-link .post-cover-placeholder, .post-list.is-grid a.post-cover-link");
			const placeholderText = (document.querySelector(".post-list.is-grid .post-cover-placeholder, .post-list.is-grid .post-cover-title")?.textContent || "").trim();
			return { imgCount: imgs.length, maxNatW, hasLink: Boolean(placeholderLink), placeholderText };
		});
		expect("双列网格封面图清晰度达标（naturalWidth >= 600）", gridInfo.maxNatW >= 600, `${gridInfo.maxNatW}px`);
		expect("双列网格无封面文章以文章标题作封面展示", gridInfo.placeholderText.includes("更新预告"), gridInfo.placeholderText.slice(0, 40));
		expect("双列网格无封面封面区域可点击跳转", gridInfo.hasLink);
		await page.evaluate(() => window.scrollTo(0, 420));
		await wait(300);
		await screenshot("18-home-grid-2col.png");
		await pdfCover.scrollIntoViewIfNeeded();
		await screenshot("18b-home-pdf-grid.png");
		// Switch back to list
		await page.locator("#post-layout-toggle").click();
		await wait(200);

		// 2) Header icons (GitHub/Bilibili/知乎) + mobile drawer scroll fix
		const navIconCount = await page.locator("header nav svg").count();
		expect("顶部导航栏恢复 SVG 图标（含 GitHub/B站/知乎）", navIconCount >= 10, `${navIconCount} 个`);

		const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
		const mobilePage = await mobileCtx.newPage();
		await mobilePage.goto(`${origin}/`, { waitUntil: "load" });
		await wait(400);
		await mobilePage.evaluate(() => window.scrollTo(0, 900));
		await wait(200);
		await mobilePage.locator("#mobile-menu-toggle").click();
		await wait(250);
		const drawerRect = await mobilePage.evaluate(() => {
			const el = document.querySelector("#mobile-nav-drawer");
			if (!el) return null;
			const r = el.getBoundingClientRect();
			const cs = getComputedStyle(el);
			return { top: r.top, height: r.height, pos: cs.position };
		});
		expect("移动端滚屏 900px 后汉堡抽屉仍固定在顶栏正下方可见", Boolean(drawerRect && drawerRect.pos === "fixed" && drawerRect.top >= 40 && drawerRect.top <= 76 && drawerRect.height > 100), JSON.stringify(drawerRect));
		await mobileCtx.close();

		// 3) Full Obsidian Music Player (local AAC M4A playlist) + Cross-page SPA persistence + BackToTop
		const localMusicConfig = await readMusicConfig(ROOT);
		const expectedTracks = localMusicConfig.mode === "local" && Array.isArray(localMusicConfig.localPlaylist)
			? localMusicConfig.localPlaylist
			: [];
		must(
			"src/config.ts 当前为 local 模式且配置了本地歌单",
			localMusicConfig.mode === "local" && expectedTracks.length > 0,
			`mode=${localMusicConfig.mode}, tracks=${expectedTracks.length}`,
		);
		const expectedTrackCount = expectedTracks.length;
		mkdirSync(MUSIC_SHOTS, { recursive: true });
		const musicShots = [];
		const captureMusicShot = async (name) => {
			const file = join(MUSIC_SHOTS, name);
			await mpPage.screenshot({ path: file });
			musicShots.push(file);
			console.log(`  📷 ${file}`);
		};
		const waitForLocalAudio = async (expectedUrl = "") => {
			await mpPage.waitForFunction((url) => {
				const audio = document.querySelector("#music-player audio");
				if (!audio) return false;
				if (url && !(audio.currentSrc || audio.src).endsWith(url)) return false;
				return Boolean(audio.error || audio.readyState >= 1);
			}, expectedUrl, { timeout: 20_000 });
			return mpPage.evaluate(() => {
				const audio = document.querySelector("#music-player audio");
				return {
					src: audio.currentSrc || audio.src,
					readyState: audio.readyState,
					duration: audio.duration,
					error: audio.error ? audio.error.code : null,
					muted: audio.muted,
					paused: audio.paused,
					currentTime: audio.currentTime,
					miniTitle: document.getElementById("mp-mini-title")?.textContent || "",
				};
			});
		};

		let metingCalls = 0;
		const audioRequests = [];
		const audioResponses = [];
		const musicCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
		await musicCtx.route(/api\.injahow\.cn\/meting/i, (route) => {
			metingCalls++;
			route.abort();
		});
		const mpPage = await musicCtx.newPage();
		mpPage.setDefaultTimeout(25_000);
		watchPage(mpPage);
		mpPage.on("request", (request) => {
			const url = request.url();
			if (/\/assets\/music\/(?!cover\/)[^/?#]+\.m4a(?:[?#]|$)/i.test(url)) {
				audioRequests.push({ url, range: request.headers()["range"] || "" });
			}
		});
		mpPage.on("response", (response) => {
			const url = response.url();
			if (/\/assets\/music\/(?!cover\/)[^/?#]+\.m4a(?:[?#]|$)/i.test(url)) {
				const headers = response.headers();
				audioResponses.push({
					url,
					status: response.status(),
					acceptRanges: headers["accept-ranges"] || "",
					contentRange: headers["content-range"] || "",
					contentType: headers["content-type"] || "",
				});
			}
		});
		const clickPlayPause = async () => {
			const miniPlay = mpPage.locator("#mp-mini-cover");
			if (await miniPlay.isVisible()) await miniPlay.click();
			else await mpPage.locator("#mp-play").click();
		};
		await mpPage.goto(`${origin}/`, { waitUntil: "load" });
		await wait(300);

		// 3a) First screen loads only track #1 (no 5-way concurrent probing); durations come from config
		const initialAudio = await waitForLocalAudio(expectedTracks[0].url);
		expect(
			"本地模式默认曲目在 Edge 中可解码（error=null, readyState>=1, duration>120s）",
			initialAudio.error === null &&
				initialAudio.readyState >= 1 &&
				Number.isFinite(initialAudio.duration) &&
				initialAudio.duration > 120,
			JSON.stringify({ ...initialAudio, duration: Number(initialAudio.duration?.toFixed?.(1)) }),
		);
		expect(
			"默认曲目展示首首本地曲目标题",
			initialAudio.miniTitle === expectedTracks[0].title,
			`${initialAudio.miniTitle} / expect ${expectedTracks[0].title}`,
		);
		expect(
			"<audio> 使用 preload=metadata（未点播放不后台下载整首音频）",
			(await mpPage.evaluate(() => document.querySelector("#music-player audio")?.getAttribute("preload"))) === "metadata",
		);
		await wait(2_000);
		const firstScreenUrls = [...new Set(audioRequests.map((item) => new URL(item.url).pathname))];
		expect(
			"首屏 2 秒内只请求第 1 首 .m4a（其余 4 首 0 网络请求）",
			firstScreenUrls.length === 1 && firstScreenUrls[0] === expectedTracks[0].url,
			firstScreenUrls.join(", ") || "(none)",
		);
		const firstScreenDurations = await mpPage.evaluate(() =>
			[...document.querySelectorAll("#mp-playlist-list .mp-track-dur")].map((el) => (el.textContent || "").trim()),
		);
		expect(
			"歌单 5 首在首帧即全部显示配置时长（3:49 / 2:32 / 3:52 / 3:57 / 4:57）",
			JSON.stringify(firstScreenDurations) === JSON.stringify(["3:49", "2:32", "3:52", "3:57", "4:57"]),
			JSON.stringify(firstScreenDurations),
		);
		const initialRangeResponses = audioResponses.filter((item) => new URL(item.url).pathname === expectedTracks[0].url);
		expect(
			"首屏 .m4a 响应为 206 Partial Content + Accept-Ranges: bytes + Content-Range",
			initialRangeResponses.length >= 1 &&
				initialRangeResponses.every((item) =>
					item.status === 206 && item.acceptRanges === "bytes" && /^bytes \d+-\d+\/\d+$/.test(item.contentRange)),
			JSON.stringify(initialRangeResponses.slice(0, 3)),
		);

		// 3b) Default autoplay + preference memory (fresh context has no asround_mp_play_pref)
		const findBlankPoint = () =>
			mpPage.evaluate(() => {
				for (const [x, y] of [[720, 90], [1330, 420], [700, 820]]) {
					const el = document.elementFromPoint(x, y);
					if (el && !el.closest("a,button,[role='slider'],input,#music-player,audio")) return { x, y };
				}
				return null;
			});
		const prefAfterLoad = await mpPage.evaluate(() => localStorage.getItem("asround_mp_play_pref"));
		expect("全新访客默认偏好不为 pause", prefAfterLoad !== "pause", String(prefAfterLoad));
		const autoplayStartBlocked = await mpPage.evaluate(() => document.querySelector("#music-player audio").paused);
		let autoplayViaInteraction = false;
		if (autoplayStartBlocked) {
			// Headless Edge blocks audible autoplay: the first user interaction must start playback
			const blankPoint = await findBlankPoint();
			if (blankPoint) await mpPage.mouse.click(blankPoint.x, blankPoint.y);
			else await mpPage.keyboard.press("Shift");
			autoplayViaInteraction = true;
		}
		await mpPage.waitForFunction(() => {
			const audio = document.querySelector("#music-player audio");
			return Boolean(audio && (!audio.paused || audio.currentTime > 0.15));
		}, null, { timeout: 10_000 }).catch(() => {});
		const autoplayState = await mpPage.evaluate(() => {
			const audio = document.querySelector("#music-player audio");
			return {
				paused: audio.paused,
				currentTime: audio.currentTime,
				pref: localStorage.getItem("asround_mp_play_pref"),
			};
		});
		expect(
			"默认自动播放：被拦截后首次点击页面空白处即可无缝起播，且不写入 pause 偏好",
			autoplayState.paused === false && autoplayState.pref !== "pause",
			JSON.stringify({ ...autoplayState, autoplayStartBlocked, autoplayViaInteraction, currentTime: Number(autoplayState.currentTime.toFixed(2)) }),
		);

		// Pause button → pref "pause" → reload stays paused, metadata still loaded, blank click does not resume
		await clickPlayPause();
		await mpPage.waitForFunction(() => document.querySelector("#music-player audio")?.paused === true, null, { timeout: 5_000 }).catch(() => {});
		const pausePref = await mpPage.evaluate(() => localStorage.getItem("asround_mp_play_pref"));
		expect("点击暂停按钮写入偏好 pause", pausePref === "pause", String(pausePref));

		await mpPage.reload({ waitUntil: "load" });
		await wait(400);
		const reloadedAudio = await waitForLocalAudio();
		const reloadBlankPoint = await findBlankPoint();
		if (reloadBlankPoint) await mpPage.mouse.click(reloadBlankPoint.x, reloadBlankPoint.y);
		await wait(600);
		const afterReload = await mpPage.evaluate(() => {
			const audio = document.querySelector("#music-player audio");
			return {
				paused: audio.paused,
				readyState: audio.readyState,
				duration: audio.duration,
				currentTime: audio.currentTime,
				pref: localStorage.getItem("asround_mp_play_pref"),
				miniTitle: document.getElementById("mp-mini-title")?.textContent || "",
			};
		});
		expect(
			"暂停后刷新页面保持暂停（audio.paused=true），且第 1 首仍保持元数据加载（readyState>=1, duration>120s）",
			reloadedAudio.error === null &&
				afterReload.paused === true &&
				afterReload.currentTime === 0 &&
				afterReload.readyState >= 1 &&
				Number.isFinite(afterReload.duration) &&
				afterReload.duration > 120 &&
				afterReload.pref === "pause" &&
				afterReload.miniTitle === expectedTracks[0].title,
			JSON.stringify({ ...afterReload, duration: Number(afterReload.duration?.toFixed?.(1)) }),
		);
		expect(
			"上次偏好为 pause 时点击页面空白处不会自动起播",
			afterReload.paused === true,
			JSON.stringify({ paused: afterReload.paused, pref: afterReload.pref }),
		);

		// Click play button → pref "play" → seekable + real mouse drag to 50% + keeps advancing
		await clickPlayPause();
		await mpPage.waitForFunction(() => {
			const audio = document.querySelector("#music-player audio");
			return Boolean(audio && !audio.paused && audio.currentTime > 0.1);
		}, null, { timeout: 15_000 }).catch(() => {});
		const playPref = await mpPage.evaluate(() => localStorage.getItem("asround_mp_play_pref"));
		expect("点击播放按钮写入偏好 play", playPref === "play", String(playPref));

		const seekableInfo = await mpPage.evaluate(() => {
			const audio = document.querySelector("#music-player audio");
			const seekable = audio.seekable;
			return {
				length: seekable.length,
				ranges: Array.from({ length: seekable.length }, (_, i) => [seekable.start(i), Number(seekable.end(i).toFixed(1))]),
				maxEnd: seekable.length ? seekable.end(seekable.length - 1) : 0,
				duration: audio.duration,
				readyState: audio.readyState,
			};
		});
		expect(
			"audio.seekable 覆盖完整时长（seekable.end(0) >= duration * 0.9）",
			seekableInfo.length >= 1 && seekableInfo.maxEnd >= seekableInfo.duration * 0.9,
			JSON.stringify(seekableInfo),
		);

		// Expand full player panel (desktop screenshot: current track + cover)
		await mpPage.locator("#mp-mini-expand").click();
		await wait(300);
		await mpPage.waitForFunction(() => {
			const img = document.getElementById("mp-panel-img");
			return Boolean(img && img.complete && img.naturalWidth > 0);
		}, null, { timeout: 10_000 }).catch(() => {});
		await captureMusicShot("music-local-desktop.png");

		// Real mouse drag on #mp-progress to 50%
		const progressBox = await mpPage.locator("#mp-progress").boundingBox();
		expect("面板内 #mp-progress 进度条可见可拖（宽度 > 100px）", Boolean(progressBox && progressBox.width > 100), JSON.stringify(progressBox));
		if (progressBox) {
			const dragY = progressBox.y + progressBox.height / 2;
			const startX = progressBox.x + progressBox.width * 0.1;
			const targetX = progressBox.x + progressBox.width * 0.5;
			await mpPage.mouse.move(startX, dragY);
			await mpPage.mouse.down();
			await mpPage.mouse.move(targetX, dragY, { steps: 12 });
			await mpPage.mouse.up();
		}
		await wait(250);
		const afterSeek = await mpPage.evaluate(() => {
			const audio = document.querySelector("#music-player audio");
			return { currentTime: audio.currentTime, duration: audio.duration, paused: audio.paused, readyState: audio.readyState };
		});
		expect(
			"真鼠标拖动 #mp-progress 到 50% 后 currentTime 落在 duration*0.5 ± 5s（不回零）",
			Number.isFinite(afterSeek.duration) &&
				Math.abs(afterSeek.currentTime - afterSeek.duration * 0.5) <= 5 &&
				afterSeek.paused === false,
			JSON.stringify({ ...afterSeek, target: Number((afterSeek.duration * 0.5).toFixed(1)), currentTime: Number(afterSeek.currentTime.toFixed(2)) }),
		);
		await wait(700);
		const afterSeekAdvance = await mpPage.evaluate(() => {
			const audio = document.querySelector("#music-player audio");
			return { currentTime: audio.currentTime, paused: audio.paused };
		});
		expect(
			"拖动松手 600ms 后继续推进、不回零",
			afterSeekAdvance.paused === false &&
				afterSeekAdvance.currentTime > afterSeek.currentTime + 0.2 &&
				afterSeekAdvance.currentTime > 5,
			JSON.stringify({ before: Number(afterSeek.currentTime.toFixed(2)), after: Number(afterSeekAdvance.currentTime.toFixed(2)) }),
		);
		await captureMusicShot("music-local-after-seek.png");

		// Open playlist drawer
		await mpPage.locator("#mp-queue").click();
		await wait(400);
		await mpPage.waitForFunction((count) => {
			const rows = [...document.querySelectorAll("#mp-playlist-list li")];
			return rows.length === count && rows.every((li) => (li.querySelector(".mp-track-dur")?.textContent || "").trim().length > 0);
		}, expectedTrackCount, { timeout: 15_000 }).catch(() => {});
		const mpState = await mpPage.evaluate(() => ({
			sliders: document.querySelectorAll("#music-player [role='slider']").length,
			tracks: document.querySelectorAll("#mp-playlist-list li").length,
			persisted: document.getElementById("music-player")?.dataset.mpInitialized === "1",
			titles: [...document.querySelectorAll("#mp-playlist-list .mp-track-title")].map((el) => el.textContent || ""),
			artists: [...document.querySelectorAll("#mp-playlist-list .mp-track-artist")].map((el) => el.textContent || ""),
			durations: [...document.querySelectorAll("#mp-playlist-list .mp-track-dur")].map((el) => el.textContent || ""),
			covers: [...document.querySelectorAll("#mp-playlist-list img.mp-track-cover")].map((img) => ({
				src: img.getAttribute("src") || "",
				complete: img.complete,
				naturalWidth: img.naturalWidth,
			})),
		}));
		expect("音乐播放器具备进度条与音量滑块", mpState.sliders >= 2, `${mpState.sliders} sliders`);
		expect(
			"歌单曲目数量与 src/config.ts localPlaylist 完全一致",
			mpState.tracks === expectedTrackCount,
			`${mpState.tracks} / ${expectedTrackCount}`,
		);
		expect(
			"歌单逐条渲染本地曲目标题与歌手",
			expectedTracks.every((track, index) => mpState.titles[index] === track.title && mpState.artists[index] === track.artist),
			JSON.stringify({ titles: mpState.titles, artists: mpState.artists }),
		);
		expect(
			"歌单全部曲目显示配置时长（3:49 / 2:32 / 3:52 / 3:57 / 4:57）",
			JSON.stringify(mpState.durations) === JSON.stringify(["3:49", "2:32", "3:52", "3:57", "4:57"]),
			JSON.stringify(mpState.durations),
		);
		expect(
			"歌单全部封面加载成功（complete && naturalWidth > 0）",
			mpState.covers.length === expectedTrackCount &&
				mpState.covers.every((cover, index) =>
					cover.complete && cover.naturalWidth > 0 && cover.src.endsWith(expectedTracks[index].cover || "")),
			JSON.stringify(mpState.covers),
		);
		await captureMusicShot("music-local-playlist.png");

		// 3c) Click through every local .m4a track and verify real decode in Edge
		await mpPage.locator("#mp-mute").click();
		await wait(150);
		const decodeResults = [];
		for (let index = 0; index < expectedTrackCount; index++) {
			if (index > 0) {
				await mpPage.locator("#mp-playlist-list .mp-track-btn").nth(index).click();
			}
			const audio = await waitForLocalAudio(expectedTracks[index].url);
			decodeResults.push({ index, expected: expectedTracks[index], ...audio });
			await mpPage.evaluate(() => document.querySelector("#music-player audio")?.pause());
			await wait(120);
		}
		const badTracks = decodeResults.filter((item) =>
			item.error !== null ||
			!Number.isFinite(item.duration) ||
			item.duration <= 120 ||
			item.readyState < 1 ||
			!item.src.endsWith(item.expected.url) ||
			item.miniTitle !== item.expected.title);
		expect(
			`逐首切歌实测全部 ${expectedTrackCount} 首本地 .m4a 在 Edge 中解码成功（error=null, readyState>=1, duration>120s）`,
			badTracks.length === 0,
			`${decodeResults.length - badTracks.length}/${expectedTrackCount} · ` +
				decodeResults.map((item) => `${item.index + 1}:${Number.isFinite(item.duration) ? item.duration.toFixed(0) : "NaN"}s`).join(", "),
		);
		const badAudioResponses = audioResponses.filter((item) =>
			item.status !== 206 || item.acceptRanges !== "bytes" || !/^bytes \d+-\d+\/\d+$/.test(item.contentRange));
		expect(
			"全部本地 .m4a 请求返回 HTTP 206 + Accept-Ranges: bytes + Content-Range",
			audioResponses.length >= expectedTrackCount && badAudioResponses.length === 0,
			`${audioResponses.length} 个响应（${[...new Set(audioResponses.map((item) => item.status))].join("/")}）` +
				(badAudioResponses.length ? ` · bad=${JSON.stringify(badAudioResponses.slice(0, 2))}` : ""),
		);

		// Covers visible on mini/panel/playlist all loaded
		const coverCheck = await mpPage.evaluate(() => [...document.querySelectorAll("#music-player img")]
			.map((img) => ({ id: img.id || img.className, complete: img.complete, naturalWidth: img.naturalWidth })));
		expect(
			"播放器迷你/面板/歌单全部封面图加载成功（complete && naturalWidth > 0）",
			coverCheck.length >= expectedTrackCount + 2 && coverCheck.every((img) => img.complete && img.naturalWidth > 0),
			JSON.stringify(coverCheck.filter((img) => !img.complete || img.naturalWidth === 0)),
		);

		// 3d) Muted real playback proves decode pipeline without autoplay errors
		await mpPage.locator("#mp-playlist-list .mp-track-btn").first().click();
		await wait(300);
		await mpPage.waitForFunction(() => {
			const audio = document.querySelector("#music-player audio");
			return Boolean(audio && (audio.error || !audio.paused || audio.currentTime > 0.15));
		}, null, { timeout: 15_000 }).catch(() => {});
		const playState = await mpPage.evaluate(() => {
			const audio = document.querySelector("#music-player audio");
			return {
				error: audio.error ? audio.error.code : null,
				muted: audio.muted,
				paused: audio.paused,
				currentTime: audio.currentTime,
				readyState: audio.readyState,
			};
		});
		expect(
			"静音模式下真实播放不抛解码错误且播放进度前进",
			playState.error === null && playState.muted === true && playState.currentTime > 0.05,
			JSON.stringify({ ...playState, currentTime: Number(playState.currentTime.toFixed(2)) }),
		);
		await mpPage.evaluate(() => document.querySelector("#music-player audio")?.pause());
		await wait(150);

		// 3e) BackToTop visible, pure circle with no outer square border, no overlap with music player
		await mpPage.locator("#mp-playlist-close").click();
		await wait(200);
		await mpPage.evaluate(() => window.scrollTo(0, 600));
		await wait(300);
		await mpPage.screenshot({ path: join(SHOTS, "19-music-player-btt.png") });
		shots.push("19-music-player-btt.png");
		const bttCheck = await mpPage.evaluate(() => {
			const btt = document.getElementById("back-to-top-fab");
			const btn = document.getElementById("back-to-top-btn");
			const mp = document.getElementById("music-player");
			if (!btt || !btn || !mp) return { ok: false, reason: "missing" };
			const br = btt.getBoundingClientRect();
			const mr = mp.getBoundingClientRect();
			const cs = getComputedStyle(btn);
			const visible = parseFloat(getComputedStyle(btt).opacity) > 0.5 && br.width >= 32;
			const isCircle = cs.borderRadius === "50%" || parseFloat(cs.borderRadius) >= br.width / 2 - 1;
			const noOuterBorder = parseFloat(cs.borderTopWidth) === 0;
			return { ok: visible && isCircle && noOuterBorder, visible, isCircle, noOuterBorder, bttBottom: Math.round(br.bottom), mpTop: Math.round(mr.top) };
		});
		expect("滚动后全局悬浮返回顶部按钮可见且为纯圆形无外框线", bttCheck.ok, JSON.stringify(bttCheck));

		// 3f) SPA navigate to /archive/ while playing: same <audio> instance keeps playing, pref stays "play", 0 Meting calls
		const pausedBeforeNav = await mpPage.evaluate(() => document.querySelector("#music-player audio")?.paused === true);
		if (pausedBeforeNav) {
			await clickPlayPause();
			await mpPage.waitForFunction(() => document.querySelector("#music-player audio")?.paused === false, null, { timeout: 10_000 }).catch(() => {});
		}
		const beforeNav = await mpPage.evaluate(() => {
			const audio = document.querySelector("#music-player audio");
			return { paused: audio.paused, currentTime: audio.currentTime, pref: localStorage.getItem("asround_mp_play_pref") };
		});
		await mpPage.evaluate(() => {
			const audio = document.querySelector("#music-player audio");
			if (audio) audio.dataset.sameInstanceTag = "alive-across-nav";
		});
		await mpPage.locator('header nav a[href="/archive/"]').first().click();
		await mpPage.waitForURL((u) => u.pathname === "/archive/");
		await wait(700);
		const afterSpa = await mpPage.evaluate(() => {
			const audio = document.querySelector("#music-player audio");
			return {
				sameAudio: audio?.dataset.sameInstanceTag === "alive-across-nav",
				stillInit: document.getElementById("music-player")?.dataset.mpInitialized === "1",
				readyState: audio?.readyState ?? 0,
				duration: audio?.duration ?? 0,
				error: audio?.error ? audio.error.code : null,
				paused: audio?.paused ?? true,
				currentTime: audio?.currentTime ?? 0,
				pref: localStorage.getItem("asround_mp_play_pref"),
				title: document.getElementById("mp-mini-title")?.textContent || "",
			};
		});
		expect(
			"SPA 切页后音乐播放器保留同一 <audio> 实例，本地音频继续播放不中断",
			afterSpa.sameAudio && afterSpa.stillInit && afterSpa.error === null && afterSpa.readyState >= 1 &&
				Number.isFinite(afterSpa.duration) && afterSpa.duration > 120 &&
				beforeNav.paused === false && afterSpa.paused === false && afterSpa.currentTime > beforeNav.currentTime,
			JSON.stringify({
				...afterSpa,
				duration: Number(afterSpa.duration?.toFixed?.(1)),
				beforeTime: Number(beforeNav.currentTime.toFixed(2)),
				afterTime: Number(afterSpa.currentTime.toFixed(2)),
			}),
		);
		expect("SPA 切页全程偏好保持 play", afterSpa.pref === "play", String(afterSpa.pref));
		expect("SPA 切页全程未请求 Meting 歌单接口", metingCalls === 0, `${metingCalls} 次`);

		// 3g) Mobile 390x844: player/footer non-overlap, 0px horizontal overflow, screenshot
		const localMobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
		const localMobilePage = await localMobileCtx.newPage();
		localMobilePage.setDefaultTimeout(25_000);
		watchPage(localMobilePage);
		await localMobilePage.goto(`${origin}/`, { waitUntil: "load" });
		await wait(500);
		await localMobilePage.waitForFunction(() => {
			const audio = document.querySelector("#music-player audio");
			return Boolean(audio && (audio.error || audio.readyState >= 1));
		}, null, { timeout: 20_000 }).catch(() => {});
		await localMobilePage.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
		await wait(300);
		const localMobileState = await localMobilePage.evaluate(() => {
			const footerLeft = document.querySelector(".site-footer .footer-left")?.getBoundingClientRect();
			const footer = document.querySelector(".site-footer")?.getBoundingClientRect();
			const mp = document.getElementById("music-player")?.getBoundingClientRect();
			const audio = document.querySelector("#music-player audio");
			const overlapsFooterLeft =
				Boolean(footerLeft && mp && mp.width > 0 && mp.height > 0) &&
				!(footerLeft.bottom <= mp.top || footerLeft.top >= mp.bottom);
			const playerInViewport = Boolean(mp && mp.left >= -0.5 && mp.right <= window.innerWidth + 0.5 && mp.bottom <= window.innerHeight + 0.5);
			return {
				overflowX: document.documentElement.scrollWidth - window.innerWidth,
				overlapsFooterLeft,
				playerInViewport,
				playerTop: mp ? Math.round(mp.top) : null,
				footerBottom: footer ? Math.round(footer.bottom) : null,
				audioReady: Boolean(audio && audio.error === null && audio.readyState >= 1 && audio.duration > 120),
			};
		});
		expect(
			"390px 移动端 0px 横向溢出，播放器在视口内且不遮挡页脚文字",
			localMobileState.overflowX <= 0 && localMobileState.playerInViewport && !localMobileState.overlapsFooterLeft,
			JSON.stringify(localMobileState),
		);
		expect("390px 移动端本地曲目仍可解码", localMobileState.audioReady, JSON.stringify(localMobileState));
		const mobileMusicFile = join(MUSIC_SHOTS, "music-local-mobile.png");
		await localMobilePage.screenshot({ path: mobileMusicFile });
		musicShots.push(mobileMusicFile);
		console.log(`  📷 ${mobileMusicFile}`);
		await localMobileCtx.close();
		expect(
			"4 张本地音乐实拍截图已生成",
			musicShots.length === 4 && musicShots.every((file) => existsSync(file) && statSync(file).size > 10_000),
			musicShots.join(", "),
		);
		await musicCtx.close();

		// 4) Article wide prose + panel-only TOC (no float mode) + single large CC watermark + Fancybox + Giscus help
		await page.goto(`${origin}/STA/`, { waitUntil: "load" });
		await wait(600);
		const staStats = await page.evaluate(() => {
			const prose = document.getElementById("article-prose");
			const proseW = prose ? prose.getBoundingClientRect().width : 0;
			const wm = document.querySelector("[data-license-watermark]")?.getAttribute("data-license-watermark") || "";
			const wmCount = document.querySelectorAll(".license-watermark .license-mark").length;
			const hasFloatToc = Boolean(document.querySelector(".toc-float, [data-toc-switch='float']"));
			const hasGiscusHelp = Boolean([...document.querySelectorAll("details summary")].find((s) => /Markdown.*公式/.test(s.textContent || "")));
			const tocText = document.getElementById("desktop-toc-list")?.textContent || "";
			const hasNumbering = /\b1\./.test(tocText) && /2-1\./.test(tocText);
			const hasRing = document.querySelectorAll("circle[pathLength], .toc-progress-ring circle, .progress-ring circle").length > 0;
			return { proseW, wm, wmCount, hasFloatToc, hasGiscusHelp, hasNumbering, hasRing };
		});
		expect("文章正文横向宽度已放宽（>= 900px @1440）", staStats.proseW >= 900, `${Math.round(staStats.proseW)}px`);
		expect("文章目录已删除悬浮模式", !staStats.hasFloatToc);
		expect("目录恢复原版层级编号（1. / 2-1.）", staStats.hasNumbering);
		expect("目录恢复 SVG 阅读进度圆环", staStats.hasRing);
		expect("版权水印为单个大号 CC 图标（与原版一致）", staStats.wm === "cc" && staStats.wmCount === 1, `wm=${staStats.wm}, count=${staStats.wmCount}`);
		expect("Giscus 恢复『Markdown 与公式写法』折叠帮助区", staStats.hasGiscusHelp);

		// Test Fancybox opens grouped article gallery (NOT PhotoSwipe)
		await page.locator("#article-prose img").first().scrollIntoViewIfNeeded();
		await page.locator("#article-prose img").first().click();
		await page.waitForSelector(".fancybox__container", { timeout: 6000 });
		await wait(450);
		const fbCheck = await page.evaluate(() => ({
			hasFancybox: Boolean(document.querySelector(".fancybox__container")),
			hasPswp: Boolean(document.querySelector(".pswp--open")),
			zIndex: parseInt(getComputedStyle(document.querySelector(".fancybox__container")).zIndex || "0", 10),
		}));
		expect("文章图片点击由 Fancybox 成组打开且层级高于顶栏（无 PhotoSwipe 冲突）", fbCheck.hasFancybox && !fbCheck.hasPswp && fbCheck.zIndex >= 1000, JSON.stringify(fbCheck));
		await screenshot("20-fancybox-article.png");
		await page.keyboard.press("Escape");
		await wait(300);

		// Screenshot wide article + single CC watermark + Giscus help expanded
		await page.locator("#article-comments details summary").first().scrollIntoViewIfNeeded();
		await page.locator("#article-comments details summary").first().click();
		await wait(300);
		await screenshot("21-license-watermark-giscus.png");

		// 5) Code block: distinct bg, JetBrains Mono, line numbers, untagged="code" badge, tagged="py" + Shiki highlight, hover copy
		await page.goto(`${origin}/posts/25-05-17_cs-_to-xlsx/`, { waitUntil: "load" });
		await wait(500);
		const firstCode = page.locator(".expressive-code .frame").first();
		await firstCode.scrollIntoViewIfNeeded();
		await wait(250);
		const codeBefore = await page.evaluate(() => {
			const bodyBg = getComputedStyle(document.body).backgroundColor;
			const frame = document.querySelector(".expressive-code .frame");
			const pre = document.querySelector(".expressive-code pre");
			const preBg = pre ? getComputedStyle(pre).backgroundColor : "";
			const gutters = document.querySelectorAll(".expressive-code .gutter").length;
			const copyBtn = document.querySelector(".expressive-code .copy-btn");
			const copyOpacityBefore = copyBtn ? parseFloat(getComputedStyle(copyBtn).opacity) : -1;
			const langAttr = frame?.getAttribute("data-language") || "";
			const badgeContent = frame ? getComputedStyle(frame, "::after").content : "";
			return { bodyBg, preBg, gutters, copyOpacityBefore, langAttr, badgeContent };
		});
		await firstCode.hover();
		await wait(250);
		const copyOpacityHover = await page.evaluate(() => {
			const copyBtn = document.querySelector(".expressive-code .copy-btn");
			return copyBtn ? parseFloat(getComputedStyle(copyBtn).opacity) : -1;
		});
		expect("代码块背景与正文背景明确区分", codeBefore.preBg !== "" && codeBefore.preBg !== codeBefore.bodyBg, `body=${codeBefore.bodyBg} vs code=${codeBefore.preBg}`);
		expect("代码块默认显示行号", codeBefore.gutters > 0, `${codeBefore.gutters} 行`);
		expect("未指明语言的代码块徽章显示为 code", codeBefore.langAttr === "code" && codeBefore.badgeContent.includes("code"), `${codeBefore.langAttr} / ${codeBefore.badgeContent}`);
		expect("代码块复制按钮默认隐藏、悬停时显示", codeBefore.copyOpacityBefore <= 0.1 && copyOpacityHover >= 0.8, `before=${codeBefore.copyOpacityBefore}, hover=${copyOpacityHover}`);
		await screenshot("22-codeblock-hover-copy.png");

		// Collapse the code block, move pointer away, and verify:
		//   1) `code` badge stays compact in the top-right (no ::after collision)
		//   2) bottom ::before linear gradient + blur fade is rendered
		const collapseBtn = page.locator(".expressive-code .collapse-toggle-btn").first();
		await collapseBtn.click();
		await page.mouse.move(10, 10);
		await wait(300);
		const collapsedCheck = await page.evaluate(() => {
			const wrap = document.querySelector(".expressive-code");
			const frame = wrap?.querySelector(".frame");
			const pre = frame?.querySelector("pre");
			if (!wrap || !frame || !pre) return { ok: false };
			const after = getComputedStyle(frame, "::after");
			const before = getComputedStyle(frame, "::before");
			const badgeW = parseFloat(after.width) || 0;
			const maskH = parseFloat(before.height) || 0;
			const preH = pre.getBoundingClientRect().height;
			const hasBlur = (before.backdropFilter || before.webkitBackdropFilter || "").includes("blur");
			const hasGrad = (before.backgroundImage || "").includes("linear-gradient");
			return {
				collapsed: wrap.classList.contains("collapsed"),
				preH: Math.round(preH),
				badgeContent: after.content,
				badgeOpacity: parseFloat(after.opacity),
				badgeW: Math.round(badgeW),
				maskH: Math.round(maskH),
				hasBlur,
				hasGrad,
			};
		});
		expect(
			"代码块收起后 code 徽章保持在右上角（不被拉伸覆盖）",
			collapsedCheck.collapsed && collapsedCheck.badgeContent.includes("code") && collapsedCheck.badgeOpacity >= 0.9 && collapsedCheck.badgeW > 0 && collapsedCheck.badgeW < 120,
			JSON.stringify(collapsedCheck),
		);
		expect(
			"代码块收起后底部显示线性渐变模糊渐隐遮罩",
			collapsedCheck.maskH >= 48 && collapsedCheck.hasGrad && collapsedCheck.hasBlur,
			JSON.stringify(collapsedCheck),
		);
		await screenshot("22c-codeblock-collapsed.png");

		// Favicon alignment check (Decision 23: unified dark SVG only, no light favicon or Mizuki .ico)
		const faviconCheck = await page.evaluate(() => {
			const links = [...document.querySelectorAll('link[rel*="icon"]')].map((el) => ({
				rel: el.getAttribute("rel"),
				href: el.getAttribute("href"),
				media: el.getAttribute("media"),
			}));
			const hasDark = links.some((l) => l.href === "/favicon/favicon-dark.svg" && !l.media);
			const hasLight = links.some(
				(l) => (l.href || "").includes("favicon-light") || (l.media || "").includes("light"),
			);
			const hasIco = links.some((l) => (l.href || "").includes(".ico"));
			return { hasDark, hasLight, hasIco, links };
		});
		expect("网站 Favicon 遵循固定暗色（仅 favicon-dark.svg，无亮色与 .ico）", faviconCheck.hasDark && !faviconCheck.hasLight && !faviconCheck.hasIco, JSON.stringify(faviconCheck.links));

		// Check a real language-tagged code block (```py in /print-Edge/) for Shiki syntax highlighting + "py" badge
		await page.goto(`${origin}/print-Edge/`, { waitUntil: "load" });
		await wait(450);
		await page.locator(".expressive-code .frame").first().scrollIntoViewIfNeeded();
		await wait(250);
		const pyCode = await page.evaluate(() => {
			const frame = document.querySelector(".expressive-code .frame");
			const colors = new Set([...document.querySelectorAll(".expressive-code .ec-line span[style*='--0']")].map((s) => s.getAttribute("style")));
			return { lang: frame?.getAttribute("data-language") || "", distinctTokenColors: colors.size };
		});
		expect("指明语言的代码块显示语言徽章并启用 Shiki 语法高亮", pyCode.lang === "py" && pyCode.distinctTokenColors >= 3, JSON.stringify(pyCode));
		await screenshot("22b-codeblock-py-highlight.png");

		// 6) About page & Friends page copy/order verification
		await page.goto(`${origin}/about/`, { waitUntil: "load" });
		await wait(300);
		const aboutCopy = await page.evaluate(() => {
			const txt = document.body.textContent || "";
			return {
				hasJetBrains: txt.includes("JetBrains Mono"),
				hasAiHero: /AI\s*Hero/i.test(txt),
				hasBuiltWith: txt.includes("Built with"),
			};
		});
		expect("/about/ 已补充 JetBrains Mono 字体说明、更新 AI Hero 重构说明并移除 Built with 字样", aboutCopy.hasJetBrains && aboutCopy.hasAiHero && !aboutCopy.hasBuiltWith, JSON.stringify(aboutCopy));

		await page.goto(`${origin}/friends/`, { waitUntil: "load" });
		await wait(300);
		const friendsOrder = await page.evaluate(() => {
			const seen = new Set();
			const list = [];
			for (const a of document.querySelectorAll("#friends-grid .friend-card a[href^='http']")) {
				const href = a.getAttribute("href") || "";
				if (!href || seen.has(href)) continue;
				seen.add(href);
				list.push(href);
			}
			return list;
		});
		expect("友链第一为 AI Hero，第二为 Mizuki", friendsOrder.length >= 2 && /aihero\.dev/i.test(friendsOrder[0]) && /mizuki/i.test(friendsOrder[1]), JSON.stringify(friendsOrder.slice(0, 3)));
		await screenshot("25-friends-aihero-first.png");

		// Issue #12: LiMingXiang's Record icon synced to the site's real favicon.svg
		const LI_ICON_URL = "https://love-learning-li.github.io/img/favicon.svg";
		const LI_SHOT = "C:/Users/Asround/AppData/Local/Temp/site-tweaks-202612/issue12-friends-icon.png";
		const liCard = page.locator("#friends-grid .friend-card", { hasText: "LiMingXiang's Record" }).first();
		await liCard.scrollIntoViewIfNeeded();
		await liCard.waitFor({ state: "visible" });
		await liCard.evaluate((card) => card.scrollIntoView({ block: "center" }));
		const liSrc = await liCard.locator(".friend-avatar-box img").getAttribute("src");
		expect(`友链 LiMingXiang's Record 图标 src 为 ${LI_ICON_URL}`, liSrc === LI_ICON_URL, String(liSrc));
		// The icon is loading="lazy" + cross-origin; wait for the real load to settle.
		for (let attempt = 0; attempt < 40; attempt += 1) {
			const settled = await liCard.locator(".friend-avatar-box img").evaluate((img) => img.complete);
			if (settled) break;
			await wait(250);
		}
		const liMetrics = await liCard.evaluate((card) => {
			const box = card.querySelector(".friend-avatar-box");
			const img = box?.querySelector("img");
			const fallback = box?.querySelector(".friend-fallback");
			if (!box || !img || !fallback) return null;
			const br = box.getBoundingClientRect();
			const ir = img.getBoundingClientRect();
			const style = getComputedStyle(img);
			return {
				complete: img.complete,
				naturalWidth: img.naturalWidth,
				naturalHeight: img.naturalHeight,
				imgDisplay: style.display,
				objectFit: style.objectFit,
				boxWidth: Math.round(br.width * 100) / 100,
				boxHeight: Math.round(br.height * 100) / 100,
				imgWidth: Math.round(ir.width * 100) / 100,
				imgHeight: Math.round(ir.height * 100) / 100,
				fallbackDisplay: getComputedStyle(fallback).display,
			};
		});
		expect(
			"LiMingXiang's Record 图标真实加载成功（complete && naturalWidth > 0）",
			Boolean(liMetrics?.complete && liMetrics.naturalWidth > 0 && liMetrics.naturalHeight > 0),
			JSON.stringify(liMetrics),
		);
		expect(
			"LiMingXiang's Record 图标加载后 .friend-fallback 保持隐藏",
			Boolean(liMetrics && liMetrics.fallbackDisplay === "none" && liMetrics.imgDisplay !== "none"),
			JSON.stringify({ fallbackDisplay: liMetrics?.fallbackDisplay, imgDisplay: liMetrics?.imgDisplay }),
		);
		const liNaturalRatio = liMetrics ? liMetrics.naturalWidth / liMetrics.naturalHeight : 0;
		const liRenderedRatio = liMetrics ? liMetrics.imgWidth / liMetrics.imgHeight : 0;
		expect(
			"LiMingXiang's Record 54×54 图标框渲染清晰无变形",
			Boolean(
				liMetrics &&
					Math.abs(liMetrics.boxWidth - 54) < 0.5 &&
					Math.abs(liMetrics.boxHeight - 54) < 0.5 &&
					// 54×54 为含 1px 边框的外框，图片填满 52×52 内框且保持正方形
					Math.abs(liMetrics.imgWidth - liMetrics.imgHeight) < 0.5 &&
					liMetrics.imgWidth >= 51.5 &&
					liMetrics.imgWidth <= 54 &&
					liMetrics.objectFit === "cover" &&
					Math.abs(liNaturalRatio - liRenderedRatio) < 0.02,
			),
			JSON.stringify({ ...liMetrics, naturalRatio: liNaturalRatio, renderedRatio: liRenderedRatio }),
		);
		await wait(300);
		mkdirSync(dirname(LI_SHOT), { recursive: true });
		await page.screenshot({ path: LI_SHOT });
		console.log(`  📷 ${LI_SHOT}`);
		await screenshot("25b-friends-limingxiang-icon.png");

		// 6) Balanced album centered last row + independent RSS/Atom pages
		await page.goto(`${origin}/albums/GameGallery_StellarBlade/`, { waitUntil: "load" });
		await wait(500);
		const balCheck = await page.evaluate(() => {
			const g = document.querySelector(".photo-gallery");
			const items = [...document.querySelectorAll(".photo-gallery .photo-item")];
			if (!g || items.length === 0) return { ok: false };
			const gr = g.getBoundingClientRect();
			const lr = items[items.length - 1].getBoundingClientRect();
			const diff = Math.abs((lr.left + lr.right) / 2 - (gr.left + gr.right) / 2);
			return { ok: g.dataset.layout === "balanced" && diff < 40, layout: g.dataset.layout, centerDiff: Math.round(diff) };
		});
		expect("等比例相册恢复原版 balanced 末行居中布局", balCheck.ok, JSON.stringify(balCheck));
		await page.locator(".photo-gallery .photo-item").last().scrollIntoViewIfNeeded();
		await wait(300);
		await screenshot("23-album-balanced-centered.png");

		await page.goto(`${origin}/atom/`, { waitUntil: "load" });
		await wait(300);
		const atomInfo = await page.evaluate(() => ({
			h1: (document.querySelector("h1")?.textContent || "").trim(),
			hasAtomUrl: (document.body.textContent || "").includes("atom.xml"),
			previewCount: document.querySelectorAll("main a[href^='/posts/'], main a[href^='/STA/'], .feed-preview-item, .post-preview-item, article").length,
		}));
		expect("/atom/ 恢复独立 Atom 订阅页（不再复用 RSS 页）", atomInfo.h1.includes("Atom") && atomInfo.hasAtomUrl, JSON.stringify(atomInfo));
		await screenshot("24-atom-independent.png");
	});

	/* ---------------- Check 8 — Giscus 4-scenario verification ------------- */

	await runStep(8, "Giscus states: success, timeout, bad repo/category & GitHub/CSP blocked", async () => {
		const readGiscus = (targetPage) =>
			targetPage.evaluate(() => {
				const section = document.getElementById("article-comments");
				const host = document.getElementById("giscus-host");
				const placeholder = section?.querySelector("[data-comments-placeholder]");
				const status = section?.querySelector("[data-comments-status]");
				const actions = section?.querySelector("[data-comments-actions]");
				const draft = section?.querySelector("[data-comments-draft]");
				const retryBtn = section?.querySelector("[data-comments-retry]");
				const widget = host?.querySelector("giscus-widget");
				const iframe = widget?.shadowRoot?.querySelector("iframe") ?? null;
				const hostRect = host?.getBoundingClientRect();
				const hostCs = host ? getComputedStyle(host) : null;
				const placeholderRect = placeholder?.getBoundingClientRect();
				const placeholderCs = placeholder ? getComputedStyle(placeholder) : null;
				const iframeCs = iframe ? getComputedStyle(iframe) : null;
				const rgbMatch = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(placeholderCs?.backgroundColor || "");
				const isDarkBg = Boolean(
					rgbMatch &&
						Number(rgbMatch[1]) < 40 &&
						Number(rgbMatch[2]) < 40 &&
						Number(rgbMatch[3]) < 40,
				);
				return {
					state: section?.dataset.commentState || "",
					readyAttr: section?.dataset.commentReady || "",
					hostReady: host?.classList.contains("is-ready") ?? false,
					hostCollapsed: host?.classList.contains("is-collapsed") ?? false,
					hostHeight: hostRect ? Math.round(hostRect.height) : -1,
					hostMinHeight: hostCs ? Number.parseFloat(hostCs.minHeight) || 0 : -1,
					hostVisibility: hostCs?.visibility || "",
					hostOpacity: hostCs ? Number.parseFloat(hostCs.opacity) : -1,
					hostInert: Boolean(host?.inert),
					hasWidget: Boolean(widget),
					hasIframe: Boolean(iframe),
					iframeVisibility: iframeCs?.visibility || "",
					placeholderHidden: placeholder ? placeholder.hidden : true,
					placeholderHeight: placeholderRect ? Math.round(placeholderRect.height) : 0,
					placeholderBg: placeholderCs?.backgroundColor || "",
					placeholderIsDark: isDarkBg,
					statusText: status?.textContent?.trim() || "",
					actionsHidden: actions ? actions.hidden : true,
					draftHidden: draft ? draft.hidden : true,
					retryText: retryBtn?.textContent?.trim() || "",
				};
			});

		const openGiscusScenario = async (routeSetup) => {
			const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
			await routeSetup(ctx);
			const p = await ctx.newPage();
			p.setDefaultTimeout(25_000);
			p.setDefaultNavigationTimeout(60_000);
			watchPage(p);
			await p.goto(`${origin}/STA/`, { waitUntil: "load" });
			await p.locator("#article-comments").scrollIntoViewIfNeeded();
			return { ctx, p };
		};

		const shotOn = async (targetPage, name) => {
			const file = join(SHOTS, name);
			await targetPage.locator("#article-comments").scrollIntoViewIfNeeded();
			await targetPage.locator("#article-comments").screenshot({ path: file });
			shots.push(name);
			console.log(`  📷 ${name}`);
		};

		// 1) Success: stays hidden before discussion metadata (even after load + resizeHeight), reveals on dataReady
		{
			const { ctx, p } = await openGiscusScenario(async (c) => {
				await c.route(/^https:\/\/giscus\.app\/.*/i, (route) => {
					route.fulfill({
						status: 200,
						headers: { "content-type": "text/html; charset=utf-8" },
						body: `<!doctype html><html><head><meta charset="utf-8"><style>
							html,body{margin:0;padding:16px;background:#0b0b0b;color:#f4f3f1;font-family:sans-serif;}
							.box{border:1px solid rgba(255,255,255,0.12);border-radius:9px;padding:16px;background:#100f0e;}
							.title{font-weight:700;margin:0 0 8px;color:#c396f5;}
							.body{margin:0;color:rgba(244,243,241,0.74);font-size:14px;}
						</style></head><body>
							<div class="box"><p class="title">Giscus 评论已就绪</p><p class="body">已收到 discussion metadata（dataReady），暗色评论框正常渲染。</p></div>
							<script>
								window.parent.postMessage({ giscus: { resizeHeight: 240 } }, "*");
								setTimeout(function () {
									window.parent.postMessage({
										giscus: {
											discussion: {
												id: "D_kwDOVLxCws4ProveIt",
												url: "https://github.com/Asround/Asround_Blog_Comments/discussions/1"
											}
										}
									}, "*");
								}, 900);
							</script>
						</body></html>`,
					});
				});
			});
			try {
				await p.waitForFunction(
					() => Boolean(document.querySelector("#giscus-host giscus-widget")?.shadowRoot?.querySelector("iframe")),
					null,
					{ timeout: 10_000 },
				);
				await wait(250);
				const beforeReady = await readGiscus(p);
				expect(
					"Giscus 成功场景：收到 discussion metadata 前 iframe 保持隐藏且高度为 0（即使已触发 load/resizeHeight）",
					!beforeReady.hostReady &&
						beforeReady.hostCollapsed &&
						beforeReady.hostHeight === 0 &&
						beforeReady.hostMinHeight === 0 &&
						beforeReady.hostVisibility === "hidden" &&
						beforeReady.iframeVisibility === "hidden" &&
						!beforeReady.placeholderHidden &&
						beforeReady.placeholderIsDark,
					JSON.stringify(beforeReady),
				);

				await p.waitForFunction(
					() => document.getElementById("article-comments")?.dataset.commentState === "ready",
					null,
					{ timeout: 10_000 },
				);
				await wait(250);
				const afterReady = await readGiscus(p);
				expect(
					"Giscus 成功场景：收到 discussion metadata 后显示评论 iframe 并隐藏占位",
					afterReady.state === "ready" &&
						afterReady.hostReady &&
						!afterReady.hostCollapsed &&
						afterReady.hostHeight >= 150 &&
						afterReady.hostVisibility === "visible" &&
						afterReady.hostOpacity === 1 &&
						!afterReady.hostInert &&
						afterReady.placeholderHidden,
					JSON.stringify(afterReady),
				);
				await shotOn(p, "26-giscus-success.png");
			} finally {
				await ctx.close();
			}
		}

		// 2) Timeout: iframe loads with light-gray body but never emits discussion metadata -> stays hidden before & after 6s timeout
		{
			const { ctx, p } = await openGiscusScenario(async (c) => {
				await c.route(/^https:\/\/giscus\.app\/.*/i, (route) => {
					route.fulfill({
						status: 200,
						headers: { "content-type": "text/html; charset=utf-8" },
						body: `<!doctype html><html><body style="margin:0;background:#e5e5e5;color:#222;padding:24px;">Unverified light-gray iframe</body></html>`,
					});
				});
			});
			try {
				await p.waitForFunction(
					() => Boolean(document.querySelector("#giscus-host giscus-widget")?.shadowRoot?.querySelector("iframe")),
					null,
					{ timeout: 10_000 },
				);
				await wait(500);
				const whileLoading = await readGiscus(p);
				expect(
					"Giscus 超时场景：加载期间隐藏浅灰 iframe 且无 140px 空白框",
					!whileLoading.hostReady &&
						whileLoading.hostHeight === 0 &&
						whileLoading.hostVisibility === "hidden" &&
						whileLoading.iframeVisibility === "hidden" &&
						whileLoading.placeholderIsDark,
					JSON.stringify(whileLoading),
				);

				await p.waitForFunction(
					() => document.getElementById("article-comments")?.dataset.commentState === "slow",
					null,
					{ timeout: 10_000 },
				);
				await wait(200);
				const afterTimeout = await readGiscus(p);
				expect(
					"Giscus 超时场景：6s 超时后仍隐藏 iframe，显示暗色占位与重试按钮（无草稿误报、无 140px 空白框）",
					afterTimeout.state === "slow" &&
						!afterTimeout.hostReady &&
						afterTimeout.hostCollapsed &&
						afterTimeout.hostHeight === 0 &&
						afterTimeout.hostMinHeight === 0 &&
						afterTimeout.hostVisibility === "hidden" &&
						afterTimeout.hostOpacity === 0 &&
						afterTimeout.hostInert &&
						afterTimeout.iframeVisibility === "hidden" &&
						!afterTimeout.placeholderHidden &&
						afterTimeout.placeholderIsDark &&
						!afterTimeout.actionsHidden &&
						afterTimeout.draftHidden &&
						afterTimeout.statusText.includes("超时"),
					JSON.stringify(afterTimeout),
				);
				await shotOn(p, "27-giscus-timeout.png");
			} finally {
				await ctx.close();
			}
		}

		// 3) Bad repo/category: giscus emits repo/category error -> removes widget, collapses host, shows dark config placeholder; retry also handles category error
		{
			let attemptCount = 0;
			const { ctx, p } = await openGiscusScenario(async (c) => {
				await c.route(/^https:\/\/giscus\.app\/.*/i, (route) => {
					attemptCount++;
					const errMsg =
						attemptCount === 1
							? "giscus is not installed on this repository"
							: "Unable to find category";
					route.fulfill({
						status: 200,
						headers: { "content-type": "text/html; charset=utf-8" },
						body: `<!doctype html><html><body style="margin:0;background:#e5e5e5;"><script>
							window.parent.postMessage({ giscus: { error: ${JSON.stringify(errMsg)} } }, "*");
						</script></body></html>`,
					});
				});
			});
			try {
				await p.waitForFunction(
					() => document.getElementById("article-comments")?.dataset.commentState === "configuration",
					null,
					{ timeout: 10_000 },
				);
				await wait(200);
				const badRepo = await readGiscus(p);
				expect(
					"Giscus 配错场景（repo 未安装）：销毁 iframe、高度归 0 并显示暗色配置错误占位",
					badRepo.state === "configuration" &&
						!badRepo.hasWidget &&
						!badRepo.hasIframe &&
						!badRepo.hostReady &&
						badRepo.hostCollapsed &&
						badRepo.hostHeight === 0 &&
						badRepo.hostMinHeight === 0 &&
						badRepo.hostVisibility === "hidden" &&
						!badRepo.placeholderHidden &&
						badRepo.placeholderIsDark &&
						!badRepo.actionsHidden &&
						badRepo.draftHidden &&
						badRepo.statusText.includes("配置"),
					JSON.stringify(badRepo),
				);
				await shotOn(p, "28-giscus-bad-config.png");

				// Click retry to verify category-not-found error also lands cleanly in configuration failstate
				await p.locator("[data-comments-retry]").click();
				await p.waitForFunction(
					() =>
						document.getElementById("article-comments")?.dataset.commentState === "configuration" &&
						!document.querySelector("#giscus-host giscus-widget"),
					null,
					{ timeout: 10_000 },
				);
				const badCategory = await readGiscus(p);
				expect(
					"Giscus 配错场景（category 错误 + 重试）：同样进入暗色配置占位且无残留 iframe",
					attemptCount >= 2 &&
						badCategory.state === "configuration" &&
						!badCategory.hasWidget &&
						badCategory.hostHeight === 0 &&
						badCategory.placeholderIsDark,
					`attempts=${attemptCount}, state=${badCategory.state}, hostHeight=${badCategory.hostHeight}`,
				);
			} finally {
				await ctx.close();
			}
		}

		// 4) GitHub / CSP blocked: exact Phase 1-A repro (307 -> github.com with frame-ancestors 'none')
		{
			const { ctx, p } = await openGiscusScenario(async (c) => {
				await c.route(/^https:\/\/giscus\.app\/.*/i, (route) => {
					route.fulfill({
						status: 307,
						headers: {
							location: "https://github.com/orgs/giscus/discussions/1298",
						},
						body: "",
					});
				});
				await c.route(/^https:\/\/github\.com\/orgs\/giscus\/discussions\/1298.*/i, (route) => {
					route.fulfill({
						status: 200,
						headers: {
							"content-type": "text/html; charset=utf-8",
							"content-security-policy": "frame-ancestors 'none'",
							"x-frame-options": "DENY",
						},
						body: "<!doctype html><html><body>GitHub Discussions 1298</body></html>",
					});
				});
			});
			try {
				await p.waitForFunction(
					() => Boolean(document.querySelector("#giscus-host giscus-widget")?.shadowRoot?.querySelector("iframe")),
					null,
					{ timeout: 10_000 },
				);
				await wait(800);
				const duringCspBlock = await readGiscus(p);
				expect(
					"Giscus 307/CSP 拦截场景：拦截发生后不露出浅灰浏览器错误框，host 高度为 0 且不可见",
					!duringCspBlock.hostReady &&
						duringCspBlock.hostCollapsed &&
						duringCspBlock.hostHeight === 0 &&
						duringCspBlock.hostMinHeight === 0 &&
						duringCspBlock.hostVisibility === "hidden" &&
						duringCspBlock.hostOpacity === 0 &&
						duringCspBlock.iframeVisibility === "hidden" &&
						duringCspBlock.placeholderIsDark,
					JSON.stringify(duringCspBlock),
				);

				await p.waitForFunction(
					() => document.getElementById("article-comments")?.dataset.commentState === "slow",
					null,
					{ timeout: 10_000 },
				);
				await wait(200);
				const afterCspTimeout = await readGiscus(p);
				expect(
					"Giscus 307/CSP 拦截场景：超时后仍隐藏被拦 iframe，显示暗色占位与 GitHub 讨论区入口",
					afterCspTimeout.state === "slow" &&
						!afterCspTimeout.hostReady &&
						afterCspTimeout.hostCollapsed &&
						afterCspTimeout.hostHeight === 0 &&
						afterCspTimeout.hostVisibility === "hidden" &&
						afterCspTimeout.hostOpacity === 0 &&
						afterCspTimeout.hostInert &&
						afterCspTimeout.iframeVisibility === "hidden" &&
						!afterCspTimeout.placeholderHidden &&
						afterCspTimeout.placeholderIsDark &&
						!afterCspTimeout.actionsHidden &&
						afterCspTimeout.draftHidden,
					JSON.stringify(afterCspTimeout),
				);
				await shotOn(p, "29-giscus-csp-blocked.png");
			} finally {
				await ctx.close();
			}
		}
	});

	/* ---------------- Check 9 — Phase 4-B visual, mobile & runtime fixes --- */

	await runStep(9, "Phase 4-B fixes: outdated notice, TOC dedup, footer, mobile code, GitHub 403, SPA recovery & Latin-1", async () => {
		// 1) D-54 outdated notice + D-49 TOC numbering deduplication
		const ZTRANS = "/posts/2026-01-10_z-trans_parameter-derivation-method/";
		await page.goto(`${origin}${ZTRANS}`, { waitUntil: "load" });
		await wait(300);
		const ztransInfo = await page.evaluate(() => {
			const notice = document.querySelector("[data-outdated-notice]");
			const noticeVisible = notice ? getComputedStyle(notice).display !== "none" : false;
			const noticeText = notice?.textContent?.trim() || "";
			const tocItems = [...document.querySelectorAll("#desktop-toc-list .toc-item a")].map((a) => ({
				text: a.querySelector(".toc-text")?.textContent?.trim() || "",
				marker: a.querySelector(".toc-marker")?.textContent?.trim() || "",
				fullText: a.textContent?.replace(/\s+/g, " ").trim() || "",
			}));
			const firstManual = tocItems.find((item) => /^1\.\s*/.test(item.text));
			const fonts = [...document.fonts]
				.filter((f) => f.family.includes("TikTokSans-VariableFont_opsz"))
				.map((f) => ({ family: f.family, unicodeRange: f.unicodeRange, status: f.status }));
			return { noticeVisible, noticeText, firstManual, tocCount: tocItems.length, fonts };
		});
		expect(
			"D-54: 每篇文章显示过时提醒卡片（无时间阈值）",
			ztransInfo.noticeVisible && ztransInfo.noticeText.includes("可能已经过时"),
			ztransInfo.noticeText.slice(0, 80),
		);
		expect(
			"D-49: 标题自带『1. 』序号时 TOC 不再叠加重复自动编号",
			Boolean(ztransInfo.firstManual) && ztransInfo.firstManual.marker === "" && !/^1\.\s*1\./.test(ztransInfo.firstManual.fullText),
			JSON.stringify(ztransInfo.firstManual),
		);
		expect(
			"D-47: TikTok Sans unicode-range 扩展覆盖 Latin-1 (U+0000-00FF) 与弯引号 (U+2018-201F)",
			ztransInfo.fonts.length > 0 &&
				ztransInfo.fonts.every((f) => /U\+0+-0*FF/i.test(f.unicodeRange) && /2018-201F/i.test(f.unicodeRange)),
			JSON.stringify(ztransInfo.fonts),
		);
		await screenshot("30-toc-dedup-and-outdated.png");

		// 2) D-39 Desktop footer vs MusicPlayer non-overlap + D-50 coverPosition
		await page.goto(`${origin}/`, { waitUntil: "load" });
		await wait(300);
		await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
		await wait(250);
		const desktopFooterCheck = await page.evaluate(() => {
			const topPillCount = document.querySelectorAll(".site-footer .top-pill").length;
			const footerLeft = document.querySelector(".site-footer .footer-left")?.getBoundingClientRect();
			const mp = document.getElementById("music-player")?.getBoundingClientRect();
			const overlaps =
				Boolean(footerLeft && mp && mp.width > 0 && mp.height > 0) &&
				!(
					footerLeft.right <= mp.left ||
					footerLeft.left >= mp.right ||
					footerLeft.bottom <= mp.top ||
					footerLeft.top >= mp.bottom
				);
			return {
				topPillCount,
				overlaps,
				footerBottom: footerLeft ? Math.round(footerLeft.bottom) : null,
				mpTop: mp ? Math.round(mp.top) : null,
			};
		});
		expect(
			"D-39 (桌面端): 已删除页脚重复 .top-pill 且页脚文字不与音乐播放器重叠",
			desktopFooterCheck.topPillCount === 0 && !desktopFooterCheck.overlaps,
			JSON.stringify(desktopFooterCheck),
		);

		// D-50: coverPosition on PDF-decrypt article cover
		await page.goto(`${origin}/PDF-decrypt/`, { waitUntil: "load" });
		await wait(200);
		const coverPos = await page.evaluate(() => {
			const img = document.querySelector(".article-cover-img");
			return img ? getComputedStyle(img).objectPosition : null;
		});
		expect(
			"D-50: 带字封面 coverPosition 生效（PDF-decrypt 为 left center / 0% 50%）",
			coverPos === "0% 50%",
			String(coverPos),
		);

		// D-52: fallback search-index.json cleaned of LaTeX commands
		const searchIndexCheck = await page.evaluate(async () => {
			const res = await fetch("/search-index.json");
			const items = await res.json();
			const mathItem = items.find((item) => String(item.url || "").includes("Normal-distribution"));
			const hasRawLatex = /\\frac|\$\$/.test(mathItem?.excerpt || "");
			const directives = JSON.stringify(items).match(/::(?:baidu|github)\b/gi) ?? [];
			return { ok: res.ok && Boolean(mathItem) && !hasRawLatex, excerpt: (mathItem?.excerpt || "").slice(0, 120), directives };
		});
		expect(
			"D-52: 降级搜索索引摘要已清理明显 LaTeX 命令（无 \\frac / $$）",
			searchIndexCheck.ok,
			searchIndexCheck.excerpt,
		);

		expect("V-4: 搜索索引不包含百度网盘或 GitHub 卡片指令", searchIndexCheck.directives.length === 0,
			`${searchIndexCheck.directives.length} 处残留`);

		// 3) Mobile 390×844 checks: D-39 footer, D-41 code scroll, D-48 meta line
		{
			const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
			const mPage = await mCtx.newPage();
			mPage.setDefaultTimeout(25_000);
			watchPage(mPage);
			try {
				// Mobile footer overlap check
				await mPage.goto(`${origin}/`, { waitUntil: "load" });
				await wait(350);
				await mPage.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
				await wait(250);
				const mobileFooter = await mPage.evaluate(() => {
					const footerLeft = document.querySelector(".site-footer .footer-left")?.getBoundingClientRect();
					const mp = document.getElementById("music-player")?.getBoundingClientRect();
					const overlaps =
						Boolean(footerLeft && mp && mp.width > 0 && mp.height > 0) &&
						!(footerLeft.bottom <= mp.top || footerLeft.top >= mp.bottom);
					return {
						overlaps,
						footerBottom: footerLeft ? Math.round(footerLeft.bottom) : null,
						mpTop: mp ? Math.round(mp.top) : null,
					};
				});
				expect(
					"D-39 (390px 移动端): 页脚文字位于固定音乐播放器上方，无重叠",
					!mobileFooter.overlaps,
					JSON.stringify(mobileFooter),
				);
				const mobileFooterShot = join(SHOTS, "31-mobile-footer-no-overlap.png");
				await mPage.screenshot({ path: mobileFooterShot });
				shots.push("31-mobile-footer-no-overlap.png");
				console.log("  📷 31-mobile-footer-no-overlap.png");

				const mobilePdf = mPage.locator('[data-post-url="/PDF-decrypt/"] .post-cover-link');
				await mobilePdf.scrollIntoViewIfNeeded();
				await mobilePdf.locator("img").evaluate((img) => img.decode());
				await mPage.screenshot({ path: join(SHOTS, "31b-mobile-pdf-list.png") });
				shots.push("31b-mobile-pdf-list.png");
				await mobilePdf.click();
				const articleCover = mPage.locator(".article-cover-img");
				await articleCover.scrollIntoViewIfNeeded();
				const fits = await articleCover.evaluate(async (img) => {
					await img.decode();
					return getComputedStyle(img).objectFit === "contain" ||
						Math.abs(img.clientHeight - img.clientWidth * img.naturalHeight / img.naturalWidth) < 1;
				});
				expect("V-1: 390px 文章页完整显示宽幅带字封面", fits);
				// Let the ClientRouter crossfade finish before capturing the article.
				await wait(450);
				await mPage.screenshot({ path: join(SHOTS, "31c-mobile-pdf-article.png") });
				shots.push("31c-mobile-pdf-article.png");

				// Mobile D-48 article meta line (no orphan ·) & D-41 mobile code scroll
				await mPage.goto(`${origin}/csv_to_xlsx/`, { waitUntil: "load" });
				await wait(350);
				const mobileArticle = await mPage.evaluate(() => {
					const metaLine = document.querySelector(".article-meta-line");
					const dotSeparators = [...(metaLine?.children ?? [])].filter(
						(el) => (el.textContent || "").trim() === "·",
					).length;
					const metaItems = metaLine?.querySelectorAll(".article-meta-item").length ?? 0;
					const pre = document.querySelector(".ah-prose .expressive-code .frame > pre");
					const codeLine = document.querySelector(".ah-prose .expressive-code .ec-line .code");
					const preCs = pre ? getComputedStyle(pre) : null;
					const codeCs = codeLine ? getComputedStyle(codeLine) : null;
					return {
						dotSeparators,
						metaItems,
						preOverflowX: preCs?.overflowX || "",
						codeWhiteSpace: codeCs?.whiteSpace || "",
						codeWordBreak: codeCs?.wordBreak || "",
						preScrollWidth: pre?.scrollWidth ?? 0,
						preClientWidth: pre?.clientWidth ?? 0,
					};
				});
				expect(
					"D-48 (390px 移动端): 文章头元信息不含孤立分隔点 ·",
					mobileArticle.dotSeparators === 0 && mobileArticle.metaItems >= 3,
					JSON.stringify({ dotSeparators: mobileArticle.dotSeparators, metaItems: mobileArticle.metaItems }),
				);
				expect(
					"D-41 (390px 移动端): 代码块采用横向滚动且不从单词中间硬折断",
					mobileArticle.preOverflowX === "auto" &&
						mobileArticle.codeWhiteSpace === "pre" &&
						mobileArticle.codeWordBreak === "normal" &&
						mobileArticle.preScrollWidth >= mobileArticle.preClientWidth,
					JSON.stringify(mobileArticle),
				);
				await mPage.locator(".ah-prose .expressive-code").first().scrollIntoViewIfNeeded();
				await wait(250);
				const mobileCodeShot = join(SHOTS, "32-mobile-code-scroll.png");
				await mPage.screenshot({ path: mobileCodeShot });
				shots.push("32-mobile-code-scroll.png");
				console.log("  📷 32-mobile-code-scroll.png");
			} finally {
				await mCtx.close();
			}
		}

		// 4) D-40 GitHub card 403 / error state hides fake 00K / Waiting... data
		{
			const ghCtx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
			await ghCtx.route(/^https:\/\/api\.github\.com\/repos\/.*/i, (route) => {
				route.fulfill({
					status: 403,
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ message: "API rate limit exceeded" }),
				});
			});
			const ghPage = await ghCtx.newPage();
			ghPage.setDefaultTimeout(25_000);
			watchPage(ghPage);
			try {
				await ghPage.goto(`${origin}/about/`, { waitUntil: "load" });
				await ghPage.waitForSelector(".card-github.fetch-error", { timeout: 10_000 });
				await wait(200);
				const ghInfo = await ghPage.evaluate(() => {
					const card = document.querySelector(".card-github.fetch-error");
					const infobar = card?.querySelector(".gc-infobar");
					const avatar = card?.querySelector(".gc-avatar");
					const desc = card?.querySelector(".gc-description")?.textContent?.trim() || "";
					const visibleText = card instanceof HTMLElement ? card.innerText : "";
					const infobarText = infobar?.textContent?.trim() || "";
					return {
						infobarDisplay: infobar ? getComputedStyle(infobar).display : "",
						avatarDisplay: avatar ? getComputedStyle(avatar).display : "",
						desc,
						infobarText,
						hasFakeValues: /00K|0K|Waiting\.\.\./.test(visibleText) || /00K|0K|Waiting\.\.\./.test(infobarText),
					};
				});
				expect(
					"D-40: GitHub 卡片 403 失败后隐藏 .gc-infobar / .gc-avatar 且无 00K / Waiting... 假数据",
					ghInfo.infobarDisplay === "none" && ghInfo.avatarDisplay === "none" && !ghInfo.hasFakeValues,
					JSON.stringify(ghInfo),
				);
				await ghPage.locator(".card-github.fetch-error").first().scrollIntoViewIfNeeded();
				const ghShot = join(SHOTS, "33-github-card-403.png");
				await ghPage.locator(".card-github.fetch-error").first().screenshot({ path: ghShot });
				shots.push("33-github-card-403.png");
				console.log("  📷 33-github-card-403.png");
			} finally {
				await ghCtx.close();
			}
		}

		// 5) D-42 image-recovery.ts SPA ClientRouter lifecycle
		await page.goto(`${origin}/`, { waitUntil: "load" });
		await wait(250);
		await page.locator('.post-title-link[href="/STA/"]').first().click();
		await page.waitForURL((url) => url.pathname === "/STA/");
		await wait(300);
		const spaRecovery = await page.evaluate(async () => {
			const prose = document.querySelector("#post-container .ah-prose");
			if (!prose) return { ok: false, reason: "no prose" };
			const img = document.createElement("img");
			img.src = "/__prove-it/spa-broken.png";
			img.alt = "SPA broken image";
			prose.prepend(img);
			await new Promise((resolve) => {
				if (img.complete) return resolve();
				img.addEventListener("error", resolve, { once: true });
				img.addEventListener("load", resolve, { once: true });
				setTimeout(resolve, 3000);
			});
			// Also dispatch astro:page-load to prove idempotent rescan works on already-failed images
			document.dispatchEvent(new Event("astro:page-load"));
			await new Promise((r) => setTimeout(r, 120));
			const panels = document.querySelectorAll(".image-recovery-panel").length;
			const hasRetry = Boolean(document.querySelector(".image-recovery-panel button.image-recovery-retry"));
			return { ok: panels === 1 && hasRetry, panels, hasRetry };
		});
		expect(
			"D-42: ClientRouter SPA 跳转后图片恢复监听与 astro:page-load 幂等重扫正常生效",
			spaRecovery.ok,
			JSON.stringify(spaRecovery),
		);
	});

	/* ---------------- Check 10 — Diary page -------------------------------- */

	await runStep(10, "Diary: 13 entries, auto ids, East-8 time, images, Fancybox, responsive screenshots", async () => {
		const diaryShotsDir = "C:/Users/Asround/AppData/Local/Temp/diary-refactor";
		mkdirSync(diaryShotsDir, { recursive: true });
		const errorsBeforeDiary = browserErrors.length;
		const response = await page.goto(`${origin}/diary/`, { waitUntil: "load" });
		await page.waitForSelector(".diary-card");
		expect("GET /diary/ 返回 200", response?.status() === 200, `status=${response?.status()}`);

		// Force lazy diary images to load so every image can be verified complete.
		const loadedImages = await page.evaluate(async () => {
			const images = [...document.querySelectorAll(".diary-images img")];
			for (const img of images) img.loading = "eager";
			await Promise.all(
				images.map((img) =>
					img.complete
						? Promise.resolve()
						: new Promise((resolve) => {
							img.addEventListener("load", resolve, { once: true });
							img.addEventListener("error", resolve, { once: true });
							setTimeout(resolve, 5000);
						}),
				),
			);
			return images.map((img) => ({
				src: img.getAttribute("src"),
				complete: img.complete,
				width: img.naturalWidth,
				height: img.naturalHeight,
				alt: img.getAttribute("alt") || "",
			}));
		});
		await wait(150);

		const diaryInfo = await page.evaluate(() => {
			const cards = [...document.querySelectorAll(".diary-card")];
			const ids = cards.map((card) => card.querySelector(".diary-id")?.textContent?.trim() || "");
			const dates = cards.map((card) => card.querySelector("time.diary-date")?.textContent?.trim() || "");
			const dateTimes = cards.map((card) => card.querySelector("time.diary-date")?.getAttribute("datetime") || "");
			const relative = cards.map((card) => card.querySelector("[data-relative-time]")?.textContent?.trim() || "");
			const text = document.querySelector(".diary-text");
			const anchor = document.querySelector('.diary-text a[href="/posts/26-03-06_personal-computer/"]');
			const overflow = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth;
			return {
				cards: cards.length,
				ids,
				dates,
				dateTimes,
				relative,
				hasAnchor: Boolean(anchor),
				fontSize: text ? parseFloat(getComputedStyle(text).fontSize) : 0,
				overflow,
			};
		});

		expect("随记页渲染 13 条随记", diaryInfo.cards === 13, `cards=${diaryInfo.cards}`);
		expect(
			"自动编号最新为 #13、最早为 #01 且倒序完整",
			diaryInfo.ids.join(",") === "#13,#12,#11,#10,#09,#08,#07,#06,#05,#04,#03,#02,#01",
			diaryInfo.ids.join(","),
		);
		expect(
			"时间统一带东八区 +08:00 偏移",
			diaryInfo.dateTimes.length === 13 && diaryInfo.dateTimes.every((value) => value.endsWith("+08:00")),
			JSON.stringify(diaryInfo.dateTimes.slice(0, 2)),
		);
		expect(
			"首条时间按 Asia/Shanghai 显示为 2027年1月1日 19:30",
			diaryInfo.dates[0]?.includes("2027年1月1日 19:30"),
			diaryInfo.dates[0],
		);
		expect(
			"末条时间显示为 2026-02-08 12:30（东八区）",
			diaryInfo.dates.at(-1)?.includes("2026") && diaryInfo.dates.at(-1)?.includes("12:30"),
			diaryInfo.dates.at(-1),
		);
		expect(
			"相对时间已填充且非占位符",
			diaryInfo.relative.length === 13 && diaryInfo.relative.every((value) => value && value !== "…"),
			JSON.stringify(diaryInfo.relative.slice(0, 2)),
		);
		expect("id 2 的 Markdown 链接渲染正确", diaryInfo.hasAnchor);
		expect(
			"全部 12 张配图加载完成且 naturalWidth > 0，alt 非空",
			loadedImages.length === 12 && loadedImages.every((img) => img.complete && img.width > 0 && img.height > 0 && img.alt.trim().length > 0),
			JSON.stringify(loadedImages.filter((img) => !img.complete || img.width === 0 || !img.alt.trim()).slice(0, 2)),
		);
		expect("桌面端 1440×900 无横向溢出", diaryInfo.overflow <= 0, `${diaryInfo.overflow}px`);

		const desktopShot = await screenshot("34-diary-desktop.png");
		copyFileSync(desktopShot, join(diaryShotsDir, "diary-desktop.png"));

		// Fancybox lightbox open/close
		const firstGalleryLink = page.locator(".diary-images a[data-fancybox]").first();
		await firstGalleryLink.scrollIntoViewIfNeeded();
		await firstGalleryLink.click();
		await page.waitForSelector(".fancybox__container", { timeout: 6000 });
		await page
			.waitForFunction(
				() => {
					const img = document.querySelector(".fancybox__container img");
					return Boolean(img && img.complete && img.naturalWidth > 0);
				},
				{ timeout: 6000 },
			)
			.catch(() => {});
		await wait(350);
		const lightboxOpen = await page.evaluate(() => {
			const container = document.querySelector(".fancybox__container");
			const img = container?.querySelector("img");
			const rect = container?.getBoundingClientRect();
			const style = container ? getComputedStyle(container) : null;
			return {
				open: Boolean(container),
				visible: Boolean(rect && rect.width > 0 && rect.height > 0 && style && style.display !== "none" && style.visibility !== "hidden"),
				imageLoaded: Boolean(img && img.complete && img.naturalWidth > 0),
				hasPswp: Boolean(document.querySelector(".pswp--open")),
			};
		});
		expect(
			"点击随记图片由 Fancybox 打开灯箱并加载原图（无 PhotoSwipe 冲突）",
			lightboxOpen.open && lightboxOpen.visible && lightboxOpen.imageLoaded && !lightboxOpen.hasPswp,
			JSON.stringify(lightboxOpen),
		);
		const lightboxShot = await screenshot("35-diary-lightbox.png");
		copyFileSync(lightboxShot, join(diaryShotsDir, "diary-lightbox.png"));
		await page.keyboard.press("Escape");
		await wait(450);
		const lightboxClosed = await page.evaluate(() => {
			const container = document.querySelector(".fancybox__container");
			if (!container || !container.isConnected) return true;
			const rect = container.getBoundingClientRect();
			const style = getComputedStyle(container);
			return rect.width === 0 || rect.height === 0 || style.display === "none" || style.visibility === "hidden";
		});
		expect("Escape 可正常关闭随记 Fancybox 灯箱", lightboxClosed);

		// Mobile 390×844
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(`${origin}/diary/`, { waitUntil: "load" });
		await page.waitForSelector(".diary-card");
		await wait(250);
		const mobileInfo = await page.evaluate(() => ({
			innerWidth: window.innerWidth,
			overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
			cards: document.querySelectorAll(".diary-card").length,
		}));
		expect(
			"移动端 390×844 渲染 13 条且 0px 横向溢出",
			mobileInfo.innerWidth === 390 && mobileInfo.cards === 13 && mobileInfo.overflow <= 0,
			JSON.stringify(mobileInfo),
		);
		const mobileShot = await screenshot("36-diary-mobile.png");
		copyFileSync(mobileShot, join(diaryShotsDir, "diary-mobile.png"));
		await page.setViewportSize(VIEWPORT);

		expect(
			"随记页验收全程无新增 pageerror / 本地 console error",
			browserErrors.length === errorsBeforeDiary,
			browserErrors.slice(errorsBeforeDiary).map((item) => item.text.slice(0, 120)).join(" | "),
		);
	});

	/* ---------------- Check 11 — Learning resources page ------------------ */

	await runStep(11, "Learning resources (/resources/): navbar narrow-desktop fit, dynamic cards, wide full-width single-column layout, filters & mobile", async () => {
		const resShotsDir = "C:/Users/Asround/AppData/Local/Temp/site-tweaks-202612";
		mkdirSync(resShotsDir, { recursive: true });
		mkdirSync(SEARCH_FIX_SHOTS, { recursive: true });
		const errorsBeforeResources = browserErrors.length;

		const realResources = await loadLearningResources({ rootDir: ROOT });
		const expectedTotal = realResources.items.length;
		const multiLinkItem = realResources.items.find((item) => item.links.length > 1) ?? realResources.items[0];

		const inspectHeaderLayout = async (label, route, width, height = 900) => {
			await page.setViewportSize({ width, height });
			const res = await page.goto(`${origin}${route}`, { waitUntil: "load" });
			await page.waitForSelector(".site-header .nav-pill");
			await wait(180);
			const metrics = await page.evaluate(() => {
				const header = document.querySelector(".site-header");
				const headerRect = header?.getBoundingClientRect();
				const navRect = document.querySelector(".primary-nav")?.getBoundingClientRect();
				const rightRect = document.querySelector(".right-tools")?.getBoundingClientRect();
				const pills = [...document.querySelectorAll(".site-header .nav-pill")].map((el) => {
					const r = el.getBoundingClientRect();
					return {
						text: (el.textContent || "").replace(/\s+/g, " ").trim(),
						height: Math.round(r.height),
						width: Math.round(r.width),
						right: Math.round(r.right),
						wrapped: r.height > 38,
					};
				});
				const overflow =
					Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth;
				const headerOverflows = header ? header.scrollWidth - header.clientWidth : 0;
				const navOverlapsRight = Boolean(navRect && rightRect && navRect.right > rightRect.left + 1);
				const navClipsHeader = Boolean(headerRect && navRect && navRect.right > headerRect.right + 1);
				return {
					innerWidth: window.innerWidth,
					overflow,
					headerOverflows,
					navOverlapsRight,
					navClipsHeader,
					pillCount: pills.length,
					anyWrapped: pills.some((pill) => pill.wrapped),
					pills,
				};
			});
			expect(
				`${label}: GET ${route} 返回 200`,
				res?.status() === 200,
				`status=${res?.status()}`,
			);
			expect(
				`${label}: 全部 ${metrics.pillCount} 个顶栏 .nav-pill 不折行、不重叠、0px 横向溢出`,
				metrics.pillCount === 7 &&
					!metrics.anyWrapped &&
					!metrics.navOverlapsRight &&
					!metrics.navClipsHeader &&
					metrics.headerOverflows <= 0 &&
					metrics.overflow <= 0,
				JSON.stringify({
					width: metrics.innerWidth,
					overflow: metrics.overflow,
					headerOverflows: metrics.headerOverflows,
					navOverlapsRight: metrics.navOverlapsRight,
					anyWrapped: metrics.anyWrapped,
				}),
			);
			return metrics;
		};

		const measureResourcesLayout = async () =>
			page.evaluate(() => {
				const header = document.querySelector(".ah-page-header");
				const headerStyle = header ? getComputedStyle(header) : null;
				const headerRect = header?.getBoundingClientRect();
				const contentLeft = headerRect
					? headerRect.left + (Number.parseFloat(headerStyle?.paddingLeft ?? "0") || 0)
					: 0;
				const contentRight = headerRect
					? headerRect.right - (Number.parseFloat(headerStyle?.paddingRight ?? "0") || 0)
					: 0;
				const gridContent = document.querySelector(".ah-grid-content")?.getBoundingClientRect();
				const listRect = document.querySelector("#resources-list")?.getBoundingClientRect();
				const cards = [...document.querySelectorAll("[data-resource-card]")].filter((el) => !el.hidden);
				const cardRects = cards.slice(0, 4).map((card) => {
					const rect = card.getBoundingClientRect();
					return {
						left: Math.round(rect.left * 10) / 10,
						right: Math.round(rect.right * 10) / 10,
						top: Math.round(rect.top * 10) / 10,
						bottom: Math.round(rect.bottom * 10) / 10,
						width: Math.round(rect.width * 10) / 10,
						height: Math.round(rect.height * 10) / 10,
					};
				});
				return {
					viewportWidth: window.innerWidth,
					contentLeft: Math.round(contentLeft * 10) / 10,
					contentRight: Math.round(contentRight * 10) / 10,
					gridRight: Math.round((gridContent?.right ?? 0) * 10) / 10,
					listLeft: Math.round((listRect?.left ?? 0) * 10) / 10,
					listRight: Math.round((listRect?.right ?? 0) * 10) / 10,
					listWidth: Math.round((listRect?.width ?? 0) * 10) / 10,
					cardRects,
					columnCount: new Set(cardRects.map((rect) => Math.round(rect.left))).size,
					visibleCards: cards.length,
					overflow:
						Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
				};
			});

		const isFullWidthSingleColumn = (layout) =>
			layout.columnCount === 1 &&
			layout.cardRects.length >= 2 &&
			Math.abs(layout.cardRects[0].left - layout.contentLeft) <= 2 &&
			Math.abs(layout.cardRects[1].left - layout.cardRects[0].left) <= 1 &&
			Math.abs(layout.cardRects[0].width - layout.listWidth) <= 2 &&
			Math.abs(layout.cardRects[1].width - layout.listWidth) <= 2 &&
			layout.cardRects[1].top > layout.cardRects[0].bottom;

		// 1) Narrow desktop (880px & 960px) on homepage (includes layout toggle button) & /resources/
		await inspectHeaderLayout("窄桌面 880px 首页", "/", 880, 900);
		await inspectHeaderLayout("窄桌面 960px 首页", "/", 960, 900);
		await inspectHeaderLayout("窄桌面 960px 学习分享页", "/resources/", 960, 900);
		const narrowShot = await screenshot("37-resources-narrow.png");
		copyFileSync(narrowShot, join(resShotsDir, "issue13-resources-narrow.png"));

		// 2) Desktop 1440×900 on /resources/
		await inspectHeaderLayout("桌面端 1440px 学习分享页", "/resources/", 1440, 900);

		const initialState = await page.evaluate((sampleId) => {
			const navActive = document.querySelector('.site-header .nav-list a.nav-pill[href="/resources/"]');
			const cards = [...document.querySelectorAll("[data-resource-card]")];
			const visibleCards = cards.filter((card) => !card.hidden);
			const sampleCard = cards.find((card) => card.dataset.id === sampleId);
			const sampleLinks = sampleCard
				? [...sampleCard.querySelectorAll("a.resource-link-btn")].map((a) => ({
					label: (a.textContent || "").trim(),
					href: a.getAttribute("href") || "",
					target: a.getAttribute("target") || "",
					rel: a.getAttribute("rel") || "",
				}))
				: [];
			return {
				navActiveText: (navActive?.textContent || "").trim(),
				navIsActive: Boolean(navActive?.classList.contains("active")),
				totalCards: cards.length,
				visibleCards: visibleCards.length,
				emptyHidden: document.getElementById("resources-empty")?.hidden ?? null,
				sampleLinks,
				allHaveAnchorId: cards.every((card) => (card.id || "").startsWith("resource-")),
			};
		}, multiLinkItem.id);

		expect(
			"顶栏「学习分享」在 /resources/ 页带 .active 高亮",
			initialState.navIsActive && initialState.navActiveText === "学习分享",
			JSON.stringify({ navIsActive: initialState.navIsActive, text: initialState.navActiveText }),
		);
		expect(
			`初始渲染全部 ${expectedTotal} 条学习分享资源、每条具备 #resource-... 锚点且空态隐藏`,
			initialState.totalCards === expectedTotal &&
				initialState.visibleCards === expectedTotal &&
				initialState.allHaveAnchorId &&
				initialState.emptyHidden === true,
			`total=${initialState.totalCards}, visible=${initialState.visibleCards}, expected=${expectedTotal}`,
		);
		expect(
			`示例卡片『${multiLinkItem.title}』含 ${multiLinkItem.links.length} 个 target=_blank 且带 noopener 的外链按钮`,
			initialState.sampleLinks.length === multiLinkItem.links.length &&
				initialState.sampleLinks.every(
					(link) => link.target === "_blank" && link.rel.split(/\s+/).includes("noopener"),
				),
			JSON.stringify(initialState.sampleLinks),
		);

		const resLayout1440 = await measureResourcesLayout();
		expect(
			"1440×900 宽屏：学习分享列表左右边界与页头内容边界齐平（偏差 ≤ 2px，无右侧留白）",
			Math.abs(resLayout1440.listRight - resLayout1440.contentRight) <= 2 &&
				Math.abs(resLayout1440.contentLeft - resLayout1440.listLeft) <= 2 &&
				resLayout1440.gridRight - resLayout1440.listRight <= 40,
			JSON.stringify({ ...resLayout1440, cardRects: undefined }),
		);
		expect(
			"1440×900 宽屏：全宽单列纵向堆叠（禁止双列网格）",
			expectedTotal < 2 || isFullWidthSingleColumn(resLayout1440),
			JSON.stringify(resLayout1440.cardRects.slice(0, 2)),
		);

		const desktopShot = await screenshot("38-resources-desktop.png");
		copyFileSync(desktopShot, join(resShotsDir, "issue13-resources-desktop.png"));

		// 2b) Wide Desktop 1920×1080 on /resources/
		await page.setViewportSize({ width: 1920, height: 1080 });
		await wait(250);
		const resLayout1920 = await measureResourcesLayout();
		expect(
			"1920×1080 宽屏：学习分享列表左右边界与页头内容边界齐平（偏差 ≤ 2px，无右侧大片留白）",
			Math.abs(resLayout1920.listRight - resLayout1920.contentRight) <= 2 &&
				Math.abs(resLayout1920.contentLeft - resLayout1920.listLeft) <= 2 &&
				resLayout1920.gridRight - resLayout1920.listRight <= 40,
			JSON.stringify({ ...resLayout1920, cardRects: undefined }),
		);
		expect(
			"1920×1080 宽屏：保持全宽单列纵向堆叠且 0px 横向溢出",
			(expectedTotal < 2 || isFullWidthSingleColumn(resLayout1920)) && resLayout1920.overflow <= 0,
			JSON.stringify(resLayout1920.cardRects.slice(0, 2)),
		);
		const desktop1920Shot = await screenshot("38b-resources-desktop-1920.png");
		copyFileSync(desktop1920Shot, join(SEARCH_FIX_SHOTS, "resources-desktop-1920.png"));

		await page.setViewportSize(VIEWPORT);
		await wait(150);

		// 3) Category & tag interactive filters (dynamically derived from resources.md)
		const readVisibleState = () =>
			page.evaluate(() => {
				const visible = [...document.querySelectorAll("[data-resource-card]")].filter((el) => !el.hidden);
				const emptyEl = document.getElementById("resources-empty");
				return {
					visibleCount: visible.length,
					titles: visible.map((el) => el.querySelector(".resource-title")?.textContent?.trim() || ""),
					emptyVisible: Boolean(emptyEl && !emptyEl.hidden),
					emptyText: document.getElementById("resources-empty-text")?.textContent?.trim() || "",
				};
			});

		for (const [cat, label] of [
			["course", "网络课程"],
			["book", "电子书籍"],
			["article", "博客与文章"],
		]) {
			const expectedCount = realResources.counts[cat];
			await page.locator(`[data-category-filter="${cat}"]`).click();
			await wait(120);
			const state = await readVisibleState();
			if (expectedCount === 0) {
				expect(
					`点击「${label}」展示空态提示且 0 条卡片可见`,
					state.visibleCount === 0 && state.emptyVisible && state.emptyText.length > 0,
					JSON.stringify(state),
				);
			} else {
				expect(
					`点击「${label}」筛选剩 ${expectedCount} 条`,
					state.visibleCount === expectedCount && !state.emptyVisible,
					JSON.stringify(state),
				);
			}
		}

		// Pick a category with items that has a selective tag for secondary narrowing
		const sampleCatWithTags = ["article", "course", "book"].find(
			(cat) => realResources.counts[cat] > 0 && realResources.items.some((item) => item.category === cat && item.tags.length > 0),
		);
		if (sampleCatWithTags) {
			await page.locator(`[data-category-filter="${sampleCatWithTags}"]`).click();
			await wait(120);
			const catItems = realResources.items.filter((item) => item.category === sampleCatWithTags);
			const sampleTag = catItems.find((item) => item.tags.length > 0).tags[0];
			const expectedTagItems = catItems.filter((item) => item.tags.includes(sampleTag));
			await page.locator(`[data-tag-filter="${sampleTag}"]`).click();
			await wait(120);
			const afterTag = await readVisibleState();
			expect(
				`点击标签 chip「#${sampleTag}」二次收窄为 ${expectedTagItems.length} 条`,
				afterTag.visibleCount === expectedTagItems.length &&
					expectedTagItems.every((item) => afterTag.titles.includes(item.title)),
				JSON.stringify(afterTag),
			);
		}

		await page.locator("#resources-clear-btn").click();
		await wait(120);
		const afterReset = await readVisibleState();
		expect(
			`点击「清除筛选」恢复全部 ${expectedTotal} 条资源`,
			afterReset.visibleCount === expectedTotal && !afterReset.emptyVisible,
			JSON.stringify(afterReset),
		);

		// 4) Mobile 390×844: drawer entry + 0px horizontal overflow
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(`${origin}/resources/`, { waitUntil: "load" });
		await page.waitForSelector("[data-resource-card]");
		await wait(220);
		const mobilePageInfo = await page.evaluate(() => ({
			innerWidth: window.innerWidth,
			overflow:
				Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
			visibleCards: [...document.querySelectorAll("[data-resource-card]")].filter((el) => !el.hidden).length,
		}));
		expect(
			`移动端 390×844 /resources/ 渲染 ${expectedTotal} 条卡片且 0px 横向溢出`,
			mobilePageInfo.innerWidth === 390 &&
				mobilePageInfo.visibleCards === expectedTotal &&
				mobilePageInfo.overflow <= 0,
			JSON.stringify(mobilePageInfo),
		);
		const mobileShot = await screenshot("39-resources-mobile.png");
		copyFileSync(mobileShot, join(resShotsDir, "issue13-resources-mobile.png"));
		copyFileSync(mobileShot, join(SEARCH_FIX_SHOTS, "resources-mobile-390.png"));

		await page.locator("#mobile-menu-toggle").click();
		await wait(200);
		const mobileDrawerInfo = await page.evaluate(() => {
			const drawer = document.getElementById("mobile-nav-drawer");
			const link = drawer?.querySelector('a.mobile-nav-item[href="/resources/"]');
			return {
				open: Boolean(drawer && !drawer.hasAttribute("hidden")),
				hasLink: Boolean(link),
				text: (link?.textContent || "").trim(),
				active: Boolean(link?.classList.contains("active")),
			};
		});
		expect(
			"移动端抽屉菜单包含「学习分享」入口且带 .active",
			mobileDrawerInfo.open &&
				mobileDrawerInfo.hasLink &&
				mobileDrawerInfo.text === "学习分享" &&
				mobileDrawerInfo.active,
			JSON.stringify(mobileDrawerInfo),
		);

		await page.setViewportSize(VIEWPORT);
		expect(
			"学习分享页验收全程无新增 pageerror / 本地 console error",
			browserErrors.length === errorsBeforeResources,
			browserErrors.slice(errorsBeforeResources).map((item) => item.text.slice(0, 120)).join(" | "),
		);
	});

	/* ---------------- Check 12 — Reading Excerpts page -------------------- */

	await runStep(12, "Reading Excerpts: nav entry, real excerpt data, book filter, copy button, wide full-width single-column layout, SPA & mobile", async () => {
		const excerptsShotsDir = "C:/Users/Asround/AppData/Local/Temp/site-tweaks-202612";
		mkdirSync(excerptsShotsDir, { recursive: true });
		const errorsBeforeExcerpts = browserErrors.length;

		// 从真实数据源读取，避免硬编码条数/书名导致内容更新后测试失效
		const realData = await loadReadingExcerpts({ rootDir: ROOT });
		const expectedTotal = realData.total;
		const normalizeText = (value) => value.replace(/\s+/g, " ").trim();
		const expectedQuotes = realData.items.map((item) => normalizeText(item.quoteText));
		const expectedNotes = realData.items.map((item) => item.note ?? "");
		const expectedNoteCount = realData.items.filter((item) => Boolean(item.note)).length;
		// 选条数最多的书做筛选验证（有多本时优先取条数 >= 2 的）
		const filterBook = [...realData.books].sort((a, b) => b.count - a.count)[0];
		const filterBookTitle = filterBook ? filterBook.title : "";
		const filterBookCount = filterBook ? filterBook.count : 0;

		await page.setViewportSize(VIEWPORT);
		const response = await page.goto(`${origin}/excerpts/`, { waitUntil: "load" });
		await page.waitForSelector("[data-excerpt-card]");
		expect("GET /excerpts/ 返回 200", response?.status() === 200, `status=${response?.status()}`);

		const desktopInfo = await page.evaluate(() => {
			const myDropdown = [...document.querySelectorAll(".primary-nav .nav-dropdown")].find((li) =>
				(li.querySelector(".nav-dropdown-trigger")?.textContent || "").includes("我的"),
			);
			const excerptsLink = myDropdown?.querySelector('a.dropdown-link[href="/excerpts/"]') ?? null;
			const excerptsLinkText = excerptsLink?.textContent?.trim() || "";
			const excerptsLinkHasIcon = Boolean(excerptsLink?.querySelector("svg.nav-icon"));
			const myTriggerActive =
				myDropdown?.querySelector(".nav-dropdown-trigger")?.classList.contains("active") ?? false;
			const excerptsLinkActive = excerptsLink?.classList.contains("active") ?? false;

			const cards = [...document.querySelectorAll("[data-excerpt-card]")];
			const blockquotes = cards.map((card) => card.querySelector("blockquote.excerpt-quote"));
			const attributions = cards.map(
				(card) => card.querySelector(".excerpt-attribution")?.textContent?.replace(/\s+/g, " ").trim() || "",
			);
			const notes = cards.map(
				(card) => card.querySelector(".excerpt-note")?.textContent?.replace(/\s+/g, " ").trim() || "",
			);
			const quotes = cards.map(
				(card) => card.querySelector("blockquote.excerpt-quote")?.textContent?.replace(/\s+/g, " ").trim() || "",
			);
			const firstQuoteEl = blockquotes[0];
			const quoteFont = firstQuoteEl ? getComputedStyle(firstQuoteEl).fontFamily : "";
			const quoteSize16 = firstQuoteEl ? Number.parseFloat(getComputedStyle(firstQuoteEl).fontSize) : 0;
			const overflow =
				Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth;
			const pills = [...document.querySelectorAll("[data-book-filter]")].map((el) => ({
				book: el.dataset.bookFilter || "",
				text: el.textContent?.replace(/\s+/g, " ").trim() || "",
				active: el.classList.contains("is-active"),
			}));
			return {
				hasLink: Boolean(excerptsLink),
				excerptsLinkText,
				excerptsLinkHasIcon,
				myTriggerActive,
				excerptsLinkActive,
				cardCount: cards.length,
				blockquoteCount: blockquotes.filter(Boolean).length,
				attributions,
				notes,
				quotes,
				quoteFont,
				quoteSize16,
				overflow,
				pills,
			};
		});

		expect(
			"顶栏『我的』下拉菜单包含『读书摘录』入口与描边图标",
			desktopInfo.hasLink &&
				desktopInfo.excerptsLinkText.includes("读书摘录") &&
				desktopInfo.excerptsLinkHasIcon,
			JSON.stringify({
				hasLink: desktopInfo.hasLink,
				text: desktopInfo.excerptsLinkText,
				hasIcon: desktopInfo.excerptsLinkHasIcon,
			}),
		);
		expect(
			"在 /excerpts/ 页面时顶栏『我的』与『读书摘录』高亮正确",
			desktopInfo.myTriggerActive && desktopInfo.excerptsLinkActive,
			`my=${desktopInfo.myTriggerActive}, link=${desktopInfo.excerptsLinkActive}`,
		);
		expect(
			`全部 ${expectedTotal} 条真实摘录渲染（与 excerpts.md 数据一致）`,
			desktopInfo.cardCount === expectedTotal,
			`cards=${desktopInfo.cardCount}, expected=${expectedTotal}`,
		);
		expect(
			"每条摘录均使用 blockquote 渲染",
			desktopInfo.blockquoteCount === expectedTotal,
			`blockquotes=${desktopInfo.blockquoteCount}`,
		);
		const joinedAttr = desktopInfo.attributions.join(" | ");
		expect(
			"每条摘录出处与真实数据中的书名/作者逐条对应（省略作者时不输出空作者）",
			desktopInfo.attributions.length === expectedTotal &&
				desktopInfo.attributions.every((attr, index) => {
					const item = realData.items[index];
					if (!item) return false;
					const hasBook = attr.includes(`《${item.book}》`);
					const hasAuthor = item.author ? attr.includes(item.author) : true;
					return hasBook && hasAuthor;
				}),
			joinedAttr,
		);
		const expectedPills = [
			{ book: "", count: expectedTotal, title: "全部" },
			...realData.books.map((book) => ({ book: book.title, count: book.count, title: book.title })),
		];
		expect(
			`书名筛选 pill 与真实书籍列表一致（全部 + ${realData.books.length} 本书）`,
			desktopInfo.pills.length === expectedPills.length &&
				desktopInfo.pills.every((pill, index) => {
					const expected = expectedPills[index];
					return (
						pill.book === expected.book &&
						pill.text.includes(expected.title) &&
						pill.text.includes(String(expected.count)) &&
						pill.active === (index === 0)
					);
				}),
			JSON.stringify(desktopInfo.pills),
		);
		const joinedNotes = desktopInfo.notes.join(" | ");
		expect(
			`摘录批注与真实数据逐条一致（${expectedNoteCount} 条批注）`,
			desktopInfo.notes.length === expectedTotal &&
				desktopInfo.notes.every(
					(note, index) => note === normalizeText(expectedNotes[index] ?? ""),
				),
			joinedNotes,
		);
		expect(
			"摘录正文与 excerpts.md 解析出的 quoteText 逐条一致",
			desktopInfo.quotes.length === expectedTotal &&
				desktopInfo.quotes.every((quote, index) => {
					const expected = expectedQuotes[index] ?? "";
					return quote === expected || quote.replace(/\s+/g, "") === expected.replace(/\s+/g, "");
				}),
			desktopInfo.quotes.map((quote) => quote.slice(0, 48)).join(" | "),
		);
		expect(
			"摘录正文遵循全局字体锁（TikTok Sans + 方正黑体-简体，无禁字）",
			desktopInfo.quoteFont.includes("TikTokSans") &&
				desktopInfo.quoteFont.includes("方正黑体-简体") &&
				forbiddenFontIn(desktopInfo.quoteFont) === null,
			desktopInfo.quoteFont,
		);
		expect("桌面端 1440×900 无横向溢出", desktopInfo.overflow <= 0, `${desktopInfo.overflow}px`);

		// --- 宽屏横向排版断言：1440×900 与 1920×1080 ---
		const measureExcerptsLayout = async () =>
			page.evaluate(() => {
				const header = document.querySelector(".ah-page-header");
				const headerStyle = header ? getComputedStyle(header) : null;
				const headerRect = header?.getBoundingClientRect();
				const contentLeft = headerRect
					? headerRect.left + (Number.parseFloat(headerStyle?.paddingLeft ?? "0") || 0)
					: 0;
				const contentRight = headerRect
					? headerRect.right - (Number.parseFloat(headerStyle?.paddingRight ?? "0") || 0)
					: 0;
				const gridContent = document.querySelector(".ah-grid-content")?.getBoundingClientRect();
				const listRect = document.querySelector("#excerpts-list")?.getBoundingClientRect();
				const filterRect = document.querySelector(".excerpts-filter-bar")?.getBoundingClientRect();
				const cards = [...document.querySelectorAll("[data-excerpt-card]")].filter((el) => !el.hidden);
				const cardRects = cards.slice(0, 4).map((card) => {
					const rect = card.getBoundingClientRect();
					return {
						left: Math.round(rect.left * 10) / 10,
						right: Math.round(rect.right * 10) / 10,
						top: Math.round(rect.top * 10) / 10,
						bottom: Math.round(rect.bottom * 10) / 10,
						width: Math.round(rect.width * 10) / 10,
						height: Math.round(rect.height * 10) / 10,
					};
				});
				return {
					viewportWidth: window.innerWidth,
					contentLeft: Math.round(contentLeft * 10) / 10,
					contentRight: Math.round(contentRight * 10) / 10,
					gridRight: Math.round((gridContent?.right ?? 0) * 10) / 10,
					listLeft: Math.round((listRect?.left ?? 0) * 10) / 10,
					listRight: Math.round((listRect?.right ?? 0) * 10) / 10,
					listWidth: Math.round((listRect?.width ?? 0) * 10) / 10,
					filterLeft: Math.round((filterRect?.left ?? 0) * 10) / 10,
					filterRight: Math.round((filterRect?.right ?? 0) * 10) / 10,
					cardRects,
					columnCount: new Set(cardRects.map((rect) => Math.round(rect.left))).size,
					visibleCards: cards.length,
					overflow:
						Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
				};
			});

		const isFullWidthSingleColumn = (layout) =>
			layout.columnCount === 1 &&
			layout.cardRects.length >= 2 &&
			Math.abs(layout.cardRects[0].left - layout.contentLeft) <= 2 &&
			Math.abs(layout.cardRects[1].left - layout.cardRects[0].left) <= 1 &&
			Math.abs(layout.cardRects[0].width - layout.listWidth) <= 2 &&
			Math.abs(layout.cardRects[1].width - layout.listWidth) <= 2 &&
			layout.cardRects[1].top > layout.cardRects[0].bottom;

		const layout1440 = await measureExcerptsLayout();
		expect(
			"1440×900 宽屏：摘录列表左右边界与页头内容边界齐平，右侧无大片留白",
			Math.abs(layout1440.listRight - layout1440.contentRight) <= 2 &&
				Math.abs(layout1440.contentLeft - layout1440.listLeft) <= 2 &&
				layout1440.gridRight - layout1440.listRight <= 40,
			JSON.stringify({ ...layout1440, cardRects: undefined }),
		);
		expect(
			"1440×900 宽屏：筛选栏左右边界与卡片区、页头对齐",
			Math.abs(layout1440.filterLeft - layout1440.contentLeft) <= 2 &&
				Math.abs(layout1440.filterRight - layout1440.contentRight) <= 2,
			`filter=${layout1440.filterLeft}-${layout1440.filterRight}, content=${layout1440.contentLeft}-${layout1440.contentRight}`,
		);
		expect(
			"1440×900 宽屏：单列纵向堆叠，卡片 100% 占满列表宽（card1/card2 left 相同、card2.top > card1.bottom）",
			expectedTotal < 2 || isFullWidthSingleColumn(layout1440),
			JSON.stringify(layout1440.cardRects.slice(0, 2)),
		);

		await page.setViewportSize({ width: 1920, height: 1080 });
		await wait(250);
		const layout1920 = await measureExcerptsLayout();
		expect(
			"1920×1080 宽屏：列表左右边界与页头内容边界齐平，右侧无大片留白",
			Math.abs(layout1920.listRight - layout1920.contentRight) <= 2 &&
				Math.abs(layout1920.contentLeft - layout1920.listLeft) <= 2 &&
				layout1920.gridRight - layout1920.listRight <= 40,
			JSON.stringify({ ...layout1920, cardRects: undefined }),
		);
		expect(
			"1920×1080 宽屏：仍为全宽单列（不切双列）且无横向溢出",
			(expectedTotal < 2 || isFullWidthSingleColumn(layout1920)) && layout1920.overflow <= 0,
			JSON.stringify(layout1920.cardRects.slice(0, 2)),
		);
		await page.setViewportSize(VIEWPORT);
		await wait(200);

		// Verify blockquote scales proportionally with --reading-font-size
		const scaledSize22 = await page.evaluate(() => {
			document.documentElement.style.setProperty("--reading-font-size", "22px");
			const el = document.querySelector("blockquote.excerpt-quote");
			const size = el ? Number.parseFloat(getComputedStyle(el).fontSize) : 0;
			document.documentElement.style.removeProperty("--reading-font-size");
			return size;
		});
		expect(
			"摘录正文随 --reading-font-size 相对缩放（16px → 22px）",
			desktopInfo.quoteSize16 > 0 && scaledSize22 > desktopInfo.quoteSize16 * 1.25,
			`${desktopInfo.quoteSize16}px → ${scaledSize22}px`,
		);

		await page.evaluate(() => window.scrollTo(0, 0));
		await wait(200);
		const desktopShot = await screenshot("40-excerpts-desktop.png");
		copyFileSync(desktopShot, join(excerptsShotsDir, "issue14-excerpts-desktop.png"));

		// Filter by book pill（从真实数据中选条数最多的书，不硬编码书名）
		must(`真实摘录数据至少包含 1 本书参与筛选验证`, Boolean(filterBookTitle));
		const targetBook = filterBookTitle;
		const targetPill = page.locator(`[data-book-filter="${targetBook}"]`);
		must(`存在《${targetBook}》书名筛选 pill`, (await targetPill.count()) === 1);
		await targetPill.click();
		await wait(200);

		const filteredState = await page.evaluate(() => {
			const visibleCards = [...document.querySelectorAll("[data-excerpt-card]")].filter((el) => !el.hidden);
			const activePill = document.querySelector("[data-book-filter].is-active");
			return {
				visibleCount: visibleCards.length,
				visibleBooks: visibleCards.map((el) => el.dataset.book || ""),
				activeBook: activePill?.dataset.bookFilter || "",
				bookParam: new URLSearchParams(window.location.search).get("book") ?? "",
				search: window.location.search,
			};
		});
		expect(
			`点击书名筛选 pill 后仅显示《${targetBook}》的 ${filterBookCount} 条摘录并同步 URL`,
			filteredState.visibleCount === filterBookCount &&
				filteredState.visibleBooks.every((book) => book === targetBook) &&
				filteredState.activeBook === targetBook &&
				filteredState.bookParam === targetBook,
			JSON.stringify(filteredState),
		);
		if (filterBookCount === 1) {
			const singleLayout = await measureExcerptsLayout();
			expect(
				"筛选后仅剩 1 条摘录时退回单列且卡片占满内容宽度",
				Math.abs(singleLayout.cardRects[0].width - singleLayout.listWidth) <= 2,
				JSON.stringify(singleLayout.cardRects[0]),
			);
		} else {
			const filteredLayout = await measureExcerptsLayout();
			expect(
				`筛选后剩 ${filterBookCount} 条摘录时仍为全宽单列且右边界与页头齐平`,
				Math.abs(filteredLayout.listRight - filteredLayout.contentRight) <= 2 &&
					(filterBookCount < 2 || isFullWidthSingleColumn(filteredLayout)),
				JSON.stringify({ ...filteredLayout, cardRects: filteredLayout.cardRects.slice(0, 2) }),
			);
		}

		const filteredShot = await screenshot("41-excerpts-filtered.png");
		copyFileSync(filteredShot, join(excerptsShotsDir, "issue14-excerpts-filtered.png"));

		// Reset back to All
		await page.locator('[data-book-filter=""]').click();
		await wait(150);
		const restoredState = await page.evaluate(() => {
			const visibleCards = [...document.querySelectorAll("[data-excerpt-card]")].filter((el) => !el.hidden);
			const activePill = document.querySelector("[data-book-filter].is-active");
			return {
				visibleCount: visibleCards.length,
				activeBook: activePill?.dataset.bookFilter ?? null,
				bookParam: new URLSearchParams(window.location.search).get("book") ?? "",
				search: window.location.search,
			};
		});
		expect(
			`切回『全部』pill 后恢复全部 ${expectedTotal} 条摘录并清除 URL 筛选`,
			restoredState.visibleCount === expectedTotal &&
				restoredState.activeBook === "" &&
				restoredState.bookParam === "",
			JSON.stringify(restoredState),
		);

		// 单条可见时的单列回退：临时隐藏其余卡片验证 CSS 规则，随后恢复
		const singleFallback = await page.evaluate(() => {
			const cards = [...document.querySelectorAll("[data-excerpt-card]")];
			const hiddenState = cards.map((card) => card.hidden);
			cards.forEach((card, index) => {
				card.hidden = index !== 0;
			});
			const list = document.querySelector("#excerpts-list");
			const listRect = list?.getBoundingClientRect();
			const cardRect = cards[0]?.getBoundingClientRect();
			const listDisplay = getComputedStyle(list).display;
			cards.forEach((card, index) => {
				card.hidden = hiddenState[index];
			});
			return {
				cardWidth: Math.round((cardRect?.width ?? 0) * 10) / 10,
				listWidth: Math.round((listRect?.width ?? 0) * 10) / 10,
				listDisplay,
			};
		});
		expect(
			"仅 1 条可见时仍为单列 flex 堆叠，卡片占满内容宽度",
			Math.abs(singleFallback.cardWidth - singleFallback.listWidth) <= 2 &&
				singleFallback.listDisplay === "flex",
			JSON.stringify(singleFallback),
		);

		// Click one-click copy button and check feedback + clipboard text
		const firstCopyBtn = page.locator("[data-excerpt-copy]").first();
		const expectedQuote = (await firstCopyBtn.getAttribute("data-quote")) || "";
		await firstCopyBtn.click();
		await page.waitForFunction(
			() => document.querySelector("[data-excerpt-copy]")?.dataset.state === "copied",
			null,
			{ timeout: 5_000 },
		);
		const copyState = await page.evaluate(async () => {
			const btn = document.querySelector("[data-excerpt-copy]");
			const checkIcon = btn?.querySelector(".icon-check");
			let clipboardText = "";
			try {
				clipboardText = await navigator.clipboard.readText();
			} catch {
				clipboardText = "";
			}
			return {
				state: btn?.dataset.state || "",
				hasCopiedClass: btn?.classList.contains("is-copied") ?? false,
				visibleText: btn?.textContent?.trim() || "",
				title: btn?.getAttribute("title") || "",
				checkVisible: checkIcon ? getComputedStyle(checkIcon).display !== "none" : false,
				clipboardText,
			};
		});
		expect(
			"点击纯图标复制按钮反馈『已复制』且剪贴板写入真实 quoteText",
			copyState.state === "copied" &&
				copyState.hasCopiedClass &&
				copyState.visibleText === "" &&
				copyState.title === "已复制" &&
				copyState.checkVisible &&
				expectedQuote.length > 0 &&
				normalizeText(expectedQuote) === expectedQuotes[0] &&
				copyState.clipboardText === expectedQuote,
			JSON.stringify({
				state: copyState.state,
				visibleText: copyState.visibleText,
				title: copyState.title,
				checkVisible: copyState.checkVisible,
				matched: copyState.clipboardText === expectedQuote,
				prefix: expectedQuote.slice(0, 48),
			}),
		);

		// SPA ClientRouter navigation test: go to /diary/ then navigate via header to /excerpts/
		await page.goto(`${origin}/diary/`, { waitUntil: "load" });
		await wait(200);
		await page.locator(".primary-nav .nav-dropdown-trigger", { hasText: "我的" }).click();
		await wait(150);
		await page.locator('.primary-nav a.dropdown-link[href="/excerpts/"]').click();
		await page.waitForURL((u) => u.pathname === "/excerpts/");
		await page.waitForSelector("[data-excerpt-card]");
		await wait(200);
		await page.locator(`[data-book-filter="${targetBook}"]`).click();
		await wait(150);
		const spaFilteredCount = await page.evaluate(
			() => [...document.querySelectorAll("[data-excerpt-card]")].filter((el) => !el.hidden).length,
		);
		await page.locator('[data-excerpt-card]:not([hidden]) [data-excerpt-copy]').first().click();
		await page.waitForFunction(
			() =>
				document.querySelector('[data-excerpt-card]:not([hidden]) [data-excerpt-copy]')?.dataset.state ===
				"copied",
			null,
			{ timeout: 5_000 },
		);
		expect(
			"SPA ClientRouter 切入 /excerpts/ 后书名筛选与一键复制依然可用",
			spaFilteredCount === filterBookCount,
			`visible=${spaFilteredCount}, expected=${filterBookCount}`,
		);

		// Mobile 390×844
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(`${origin}/excerpts/`, { waitUntil: "load" });
		await page.waitForSelector("[data-excerpt-card]");
		await wait(250);
		const mobileInfo = await page.evaluate(() => {
			const overflowingElements = [...document.querySelectorAll("[data-excerpts-root] *")]
				.filter((el) => {
					const rect = el.getBoundingClientRect();
					return rect.width > 0 && (rect.right > window.innerWidth + 1 || rect.left < -1);
				})
				.map((el) => el.className || el.tagName)
				.slice(0, 6);
			return {
				innerWidth: window.innerWidth,
				overflow:
					Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
				cards: document.querySelectorAll("[data-excerpt-card]").length,
				pillTitleClipped:
					(() => {
						const title = document.querySelector(".book-pill-title");
						return title ? title.scrollWidth > title.clientWidth + 1 : false;
					})(),
				overflowingElements,
				mobileDrawerHasLink: Boolean(
					document.querySelector('#mobile-nav-drawer a.mobile-nav-item[href="/excerpts/"].active'),
				),
				firstCards: [...document.querySelectorAll("[data-excerpt-card]")].slice(0, 2).map((card) => {
					const rect = card.getBoundingClientRect();
					return {
						left: Math.round(rect.left * 10) / 10,
						top: Math.round(rect.top * 10) / 10,
						width: Math.round(rect.width * 10) / 10,
					};
				}),
				listDisplay: getComputedStyle(document.querySelector("#excerpts-list")).display,
			};
		});
		expect(
			`移动端 390×844 渲染全部 ${expectedTotal} 条摘录、抽屉入口高亮且 0px 横向溢出`,
			mobileInfo.innerWidth === 390 &&
				mobileInfo.cards === expectedTotal &&
				mobileInfo.mobileDrawerHasLink &&
				mobileInfo.overflow <= 0 &&
				mobileInfo.overflowingElements.length === 0,
			JSON.stringify({ ...mobileInfo, firstCards: undefined }),
		);
		expect(
			"移动端 390×844 保持全宽单列纵向堆叠（两卡 left 相同、card2.top > card1.top）",
			mobileInfo.firstCards.length === 2 &&
				Math.abs(mobileInfo.firstCards[0].left - mobileInfo.firstCards[1].left) <= 1 &&
				mobileInfo.firstCards[1].top > mobileInfo.firstCards[0].top + 10,
			JSON.stringify({ firstCards: mobileInfo.firstCards, listDisplay: mobileInfo.listDisplay }),
		);
		const mobileShot = await screenshot("42-excerpts-mobile.png");
		copyFileSync(mobileShot, join(excerptsShotsDir, "issue14-excerpts-mobile.png"));
		await page.setViewportSize(VIEWPORT);

		expect(
			"读书摘录页验收全程无新增 pageerror / 本地 console error",
			browserErrors.length === errorsBeforeExcerpts,
			browserErrors.slice(errorsBeforeExcerpts).map((item) => item.text.slice(0, 120)).join(" | "),
		);
	});

	/* ---------------- Check 13 — error guard ------------------------------ */

	await runStep(13, "No page errors / no local console errors", async () => {
		expect(
			"全程没有 pageerror 或本地 console error",
			browserErrors.length === 0,
			browserErrors.length === 0
				? "0 个"
				: browserErrors
						.slice(0, 5)
						.map((item) => `[${item.kind}] ${item.text.slice(0, 160)}${item.url ? ` @ ${item.url}` : ""}`)
						.join(" | "),
		);
		if (ignoredErrors.length > 0) {
			console.log(
				`  ℹ 已忽略 ${ignoredErrors.length} 条第三方（giscus / 音乐 API / GitHub）错误，本地资源错误不受影响`,
			);
		}
	});
} finally {
	if (browser) await browser.close().catch(() => {});
	if (serverHandle) {
		serverHandle.server.closeAllConnections?.();
		await new Promise((done) => serverHandle.server.close(done));
	}
	if (existsSync(TEMP_BAD_CSS)) unlinkSync(TEMP_BAD_CSS);
}

/* ------------------------------------------------------------------------- */
/* Summary                                                                    */
/* ------------------------------------------------------------------------- */

const allAssertions = steps.flatMap((step) => step.assertions);
const passed = allAssertions.filter((item) => item.ok).length;
const failed = allAssertions.filter((item) => !item.ok);
const aborted = steps.filter((step) => step.error);
const ok = failed.length === 0 && aborted.length === 0;

console.log("\n══════════════════════════════════════════════════════════");
console.log("prove-it — 端到端验证报告");
console.log("══════════════════════════════════════════════════════════");

for (const step of steps) {
	const own = step.assertions;
	const ownPassed = own.filter((item) => item.ok).length;
	const status = step.error || ownPassed !== own.length ? "FAIL" : "PASS";
	console.log(
		`${status === "PASS" ? "✓" : "✗"} Check ${step.id} — ${step.title} → ${ownPassed}/${own.length}`,
	);
	if (step.error) console.log(`    ! 中断：${step.error}`);
	for (const item of own.filter((entry) => !entry.ok)) {
		console.log(`    ✗ ${item.label}${item.detail ? ` — ${item.detail}` : ""}`);
	}
}

console.log("");
console.log("做了什么：真浏览器（本地 Edge + playwright-core）跑通字体护栏负向测试、正文相对缩放、搜索高亮、");
console.log("          归档筛选、分享海报、打印、章节复制、目录、图片恢复、相册布局、学习分享、读书摘录与 404 回退，全程零控制台错误。");
console.log(`测试：node scripts/prove-it.mjs → 通过 ${passed}，失败 ${failed.length}`);
console.log(`截图：${SHOTS.replace(ROOT + sep, "").replace(/\\/g, "/")}/ (${shots.length} 张)`);
console.log(
	`没验证到的：${
		browserErrors.length === 0
			? "无（第三方 giscus / 音乐 API 错误已按白名单忽略：" + (ignoredErrors.length || 0) + " 条，本地资源错误零容忍）"
			: "控制台有 " + browserErrors.length + " 条错误，见上"
	}`,
);

if (ignoredErrors.length > 0) {
	console.log("\n已忽略的第三方错误：");
	for (const item of [...new Set(ignoredErrors.map((entry) => `${entry.text.split(/\r?\n/)[0].slice(0, 140)}${entry.url ? ` @ ${entry.url}` : ""}`))].slice(0, 8)) {
		console.log(`  - ${item}`);
	}
}

if (!ok) {
	console.log("\n结果：FAIL");
	process.exitCode = 1;
} else {
	console.log("\n结果：PASS");
	process.exitCode = 0;
}

function escapeHtml(value) {
	return String(value)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}
