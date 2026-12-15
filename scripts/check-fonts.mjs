#!/usr/bin/env node
/**
 * check-fonts.mjs — standalone font guardrail.
 *
 * The site is only allowed to use:
 *   - TikTokSans-VariableFont_opsz,slnt,wdth,wght
 *   - 方正黑体-简体
 *
 * Usage: node scripts/check-fonts.mjs
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const REQUIRED_FONT_FILES = [
	"public/assets/font/TikTokSans-VariableFont_opsz,slnt,wdth,wght.woff2",
	"public/assets/font/方正黑体-简体.woff2",
	"public/assets/font/jetbrains-mono-latin-wght-normal.woff2",
	"public/assets/font/jetbrains-mono-latin-ext-wght-normal.woff2",
	"public/assets/font/jetbrains-mono-latin-wght-italic.woff2",
];

const OPTIONAL_FONT_FILES = [
	"public/assets/font/TikTokSans-VariableFont_opsz,slnt,wdth,wght.ttf",
	"public/assets/font/方正黑体-简体.TTF",
];

const SCAN_TARGETS = ["astro.config.mjs", "public/giscus.css"];
const SRC_DIR = "src";
const SCAN_EXTENSIONS = new Set([".astro", ".css", ".ts", ".js", ".mjs"]);
const SKIP_DIRS = new Set(["content", "node_modules", ".git", "dist", ".astro", "public", "scripts"]);

/** Font names that must never appear in source. */
const FORBIDDEN_FONTS = [
	["Geist", /geist/i],
	["Source Serif", /source\s+serif/i],
	["Noto Serif", /noto\s+serif/i],
	["Songti", /songti/i],
	["SimSun", /simsun/i],
	["Georgia", /georgia/i],
	["Cambria", /cambria/i],
	["Roboto", /roboto/i],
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
	["@fontsource", /@fontsource/i],
];

/** Package names that pull in fonts we do not allow. */
const FORBIDDEN_PACKAGE_PATTERNS = [
	/^@fontsource(?:\/|$)/i,
	/^@fontsource-variable(?:\/|$)/i,
	/^typeface-/i,
	/^font-/i,
];

const errors = [];
const warnings = [];
const seen = new Set();

function fail(message) {
	if (seen.has(message)) return;
	seen.add(message);
	errors.push(message);
}

function warn(message) {
	if (seen.has(message)) return;
	seen.add(message);
	warnings.push(message);
}

function relPath(fullPath) {
	return relative(ROOT, fullPath).replace(/\\/g, "/");
}

function walk(dir) {
	const files = [];
	if (!existsSync(dir)) return files;

	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (SKIP_DIRS.has(entry.name)) continue;
			files.push(...walk(full));
		} else if (SCAN_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
			files.push(full);
		}
	}

	return files;
}

// ---------------------------------------------------------------------------
// 1. Required font files exist and are non-empty.
// ---------------------------------------------------------------------------
for (const rel of REQUIRED_FONT_FILES) {
	const full = join(ROOT, rel);
	if (!existsSync(full)) {
		fail(`missing required font file: ${rel}`);
	} else if (statSync(full).size === 0) {
		fail(`required font file is empty: ${rel}`);
	}
}

for (const rel of OPTIONAL_FONT_FILES) {
	const full = join(ROOT, rel);
	if (!existsSync(full)) {
		warn(`optional fallback font missing: ${rel}`);
	} else if (statSync(full).size === 0) {
		warn(`optional fallback font is empty: ${rel}`);
	}
}

// ---------------------------------------------------------------------------
// 2. package.json must not list @fontsource or other font packages.
// ---------------------------------------------------------------------------
const packagePath = join(ROOT, "package.json");
if (!existsSync(packagePath)) {
	fail("package.json not found");
} else {
	const raw = readFileSync(packagePath, "utf8");

	if (/@fontsource/i.test(raw)) {
		fail("package.json references @fontsource");
	}

	let pkg;
	try {
		pkg = JSON.parse(raw);
	} catch {
		fail("package.json is not valid JSON");
	}

	if (pkg) {
		for (const section of [
			"dependencies",
			"devDependencies",
			"peerDependencies",
			"optionalDependencies",
		]) {
			const deps = pkg[section];
			if (!deps || typeof deps !== "object") continue;
			for (const name of Object.keys(deps)) {
				if (FORBIDDEN_PACKAGE_PATTERNS.some((pattern) => pattern.test(name))) {
					fail(`package.json ${section} contains forbidden font package: ${name}`);
				}
			}
		}
	}
}

// ---------------------------------------------------------------------------
// 3. Scan source for forbidden font names.
// ---------------------------------------------------------------------------
const targets = [
	...SCAN_TARGETS.map((rel) => join(ROOT, rel)),
	...walk(join(ROOT, SRC_DIR)),
];

const scanned = new Set();

for (const full of targets) {
	const rel = relPath(full);
	if (!existsSync(full)) {
		warn(`scan target not found: ${rel}`);
		continue;
	}

	scanned.add(rel);
	const lines = readFileSync(full, "utf8").split(/\r?\n/);

	for (let index = 0; index < lines.length; index++) {
		const line = lines[index];
		for (const [name, pattern] of FORBIDDEN_FONTS) {
			if (pattern.test(line)) {
				fail(`${rel}:${index + 1}: forbidden font "${name}"`);
			}
		}
	}
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
console.log("Font guardrail — TikTok Sans + 方正黑体 (prose/UI) & JetBrains Mono (code only)");
console.log(`Scanned ${scanned.size} file${scanned.size === 1 ? "" : "s"}.`);

for (const warning of warnings) {
	console.warn(`  warn  ${warning}`);
}

if (errors.length > 0) {
	console.error(`\n✗ FAIL — ${errors.length} violation${errors.length === 1 ? "" : "s"}:`);
	for (const error of errors) {
		console.error(`  - ${error}`);
	}
	process.exit(1);
}

console.log("✓ Required font files exist and are non-empty.");
console.log("✓ package.json has no @fontsource or forbidden font packages.");
console.log("✓ No forbidden font names in astro.config.mjs, public/giscus.css or src/.");
console.log("PASS");
