#!/usr/bin/env node
/**
 * SEO Contract Verification Script
 * Scans dist/ to verify SEO requirements are met.
 *
 * Requirements:
 * 1. Sitemap has no case-insensitive duplicates
 * 2. Sitemap has no /posts/ index page
 * 3. Every article has canonical, og:image, twitter title/description, JSON-LD
 * 4. No hreflang tags anywhere
 */

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST_DIR = join(__dirname, "../dist");

if (!existsSync(DIST_DIR)) {
	console.error("❌ dist/ directory not found. Run 'npm run build' first.");
	process.exit(1);
}

let errors = [];
let warnings = [];

// Helper to read file
function readFile(path) {
	try {
		return readFileSync(path, "utf-8");
	} catch {
		return null;
	}
}

// Helper to find all HTML files
function findHtmlFiles(dir, files = []) {
	const items = readdirSync(dir, { withFileTypes: true });
	for (const item of items) {
		const fullPath = join(dir, item.name);
		if (item.isDirectory()) {
			findHtmlFiles(fullPath, files);
		} else if (item.name === "index.html") {
			files.push(fullPath);
		}
	}
	return files;
}

// Check 1: Sitemap verification
console.log("\n📋 Checking sitemap...");
const sitemapPath = join(DIST_DIR, "sitemap-0.xml");
if (!existsSync(sitemapPath)) {
	errors.push("sitemap-0.xml not found in dist/");
} else {
	const sitemap = readFile(sitemapPath);
	const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

	// Check for /posts/ index
	const hasPostsIndex = urls.some((url) => url.endsWith("/posts/"));
	if (hasPostsIndex) {
		errors.push("Sitemap contains /posts/ index page (should be excluded)");
	}

	// Check for case-insensitive duplicates
	const lowerMap = new Map();
	for (const url of urls) {
		const path = url.replace("https://asround-blog.pages.dev", "");
		const lower = path.toLowerCase();
		if (!lowerMap.has(lower)) {
			lowerMap.set(lower, []);
		}
		lowerMap.get(lower).push(path);
	}

	const duplicates = [];
	for (const [lower, paths] of lowerMap) {
		if (paths.length > 1) {
			duplicates.push({ lower, paths });
		}
	}

	if (duplicates.length > 0) {
		errors.push(`Sitemap has ${duplicates.length} case-insensitive duplicate(s):`);
		for (const dup of duplicates) {
			errors.push(`  - ${dup.lower}: ${dup.paths.join(", ")}`);
		}
	}

	console.log(`  ✓ Found ${urls.length} URLs in sitemap`);
	if (duplicates.length === 0 && !hasPostsIndex) {
		console.log("  ✓ No case-insensitive duplicates");
		console.log("  ✓ No /posts/ index page");
	}
}

// Check 2: Article metadata verification
console.log("\n📝 Checking article metadata...");
const postsDir = join(DIST_DIR, "posts");
const permalinkDirs = [
	"Analog-CMOS", "CheatSheet", "IC-3rd-Year", "IC-Process",
	"Normal-distribution-probability-density-function", "PDF-decrypt",
	"Personal-computer", "STA", "Solid-state-physics", "Summer-camp",
	"Update-Preview", "VLOOK-feeling", "calibre_index", "csv_to_xlsx",
	"methods-of-mathmatical-physics", "paper-of-methods-of-mathmatical-physics",
	"print-Edge",
];

let articleCount = 0;
let articlesWithIssues = [];

// Check posts directory
if (existsSync(postsDir)) {
	const postDirs = readdirSync(postsDir, { withFileTypes: true })
		.filter((d) => d.isDirectory())
		.map((d) => d.name);

	for (const postDir of postDirs) {
		const htmlPath = join(postsDir, postDir, "index.html");
		if (!existsSync(htmlPath)) continue;

		articleCount++;
		const html = readFile(htmlPath);
		if (!html) continue;

		const issues = [];

		// Check canonical
		if (!html.includes('rel="canonical"')) {
			issues.push("missing canonical link");
		}

		// Check og:image
		if (!html.includes('property="og:image"')) {
			issues.push("missing og:image");
		}

		// Check twitter:title
		if (!html.includes('name="twitter:title"')) {
			issues.push("missing twitter:title");
		}

		// Check twitter:description
		if (!html.includes('name="twitter:description"')) {
			issues.push("missing twitter:description");
		}

		// Check JSON-LD
		if (!html.includes('type="application/ld+json"') || !html.includes('BlogPosting')) {
			issues.push("missing BlogPosting JSON-LD");
		}

		if (issues.length > 0) {
			articlesWithIssues.push({ path: `/posts/${postDir}/`, issues });
		}
	}
}

// Check permalink directories
for (const permalink of permalinkDirs) {
	const htmlPath = join(DIST_DIR, permalink, "index.html");
	if (!existsSync(htmlPath)) continue;

	articleCount++;
	const html = readFile(htmlPath);
	if (!html) continue;

	const issues = [];

	// Check canonical
	if (!html.includes('rel="canonical"')) {
		issues.push("missing canonical link");
	}

	// Check og:image
	if (!html.includes('property="og:image"')) {
		issues.push("missing og:image");
	}

	// Check twitter:title
	if (!html.includes('name="twitter:title"')) {
		issues.push("missing twitter:title");
	}

	// Check twitter:description
	if (!html.includes('name="twitter:description"')) {
		issues.push("missing twitter:description");
	}

	// Check JSON-LD
	if (!html.includes('type="application/ld+json"') || !html.includes('BlogPosting')) {
		issues.push("missing BlogPosting JSON-LD");
	}

	if (issues.length > 0) {
		articlesWithIssues.push({ path: `/${permalink}/`, issues });
	}
}

console.log(`  ✓ Checked ${articleCount} articles`);
if (articlesWithIssues.length === 0) {
	console.log("  ✓ All articles have required metadata");
} else {
	errors.push(`${articlesWithIssues.length} article(s) missing metadata:`);
	for (const article of articlesWithIssues) {
		errors.push(`  - ${article.path}: ${article.issues.join(", ")}`);
	}
}

// Check 3: No hreflang anywhere
console.log("\n🌐 Checking for hreflang...");
const allHtmlFiles = findHtmlFiles(DIST_DIR);
let hreflangCount = 0;

for (const htmlPath of allHtmlFiles) {
	const html = readFile(htmlPath);
	if (html && html.includes('hreflang')) {
		hreflangCount++;
		const relPath = htmlPath.replace(DIST_DIR, "").replace(/\\/g, "/");
		warnings.push(`hreflang found in ${relPath}`);
	}
}

if (hreflangCount === 0) {
	console.log("  ✓ No hreflang tags found");
} else {
	warnings.push(`Found ${hreflangCount} file(s) with hreflang`);
}

// Summary
console.log("\n" + "=".repeat(50));
if (errors.length > 0) {
	console.log("❌ ERRORS:");
	for (const error of errors) {
		console.log(`  ${error}`);
	}
}
if (warnings.length > 0) {
	console.log("⚠️  WARNINGS:");
	for (const warning of warnings) {
		console.log(`  ${warning}`);
	}
}
if (errors.length === 0) {
	console.log("✅ All SEO contract checks passed!");
	process.exit(0);
} else {
	console.log(`\n❌ ${errors.length} error(s) found`);
	process.exit(1);
}
