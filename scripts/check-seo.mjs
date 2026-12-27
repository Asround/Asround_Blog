#!/usr/bin/env node
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { parse } from "node-html-parser";
import { parseFrontmatter } from "@astrojs/markdown-remark";
import { loadDiaryEntries } from "../src/utils/diary-loader.ts";
import { searchCases } from "./search-cases.mjs";
import { matchesSearchText, matchingSearchExcerpt, highlightSearchText } from "../src/utils/search-utils.ts";

const root = path.resolve(".");
const dist = path.join(root, "dist");
const errors = [];
const filesUnder = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
 const target = path.join(dir, entry.name);
 return entry.isDirectory() ? filesUnder(target) : [target];
});
function sourcePosts() {
 const base = path.join(root, "src/content/posts");
 return filesUnder(base).filter((file) => file.toLowerCase().endsWith(".md")).map((file) => {
  const relative = path.relative(base, file).replace(/\\/g, "/").replace(/\.md$/i, "").replace(/\/index$/i, "");
  const frontmatter = parseFrontmatter(readFileSync(file, "utf8")).frontmatter;
  const id = String(frontmatter.slug || relative.split("/").map((part) => part.toLowerCase()).join("/"));
  return { file, id, data: frontmatter };
 });
}
function fail(message) { errors.push(message); }
if (!existsSync(dist)) throw new Error("dist/ directory not found. Run pnpm build first.");
const posts = sourcePosts().filter((post) => post.data.draft !== true);
const htmlFiles = filesUnder(dist).filter((file) => file.endsWith(".html"));
const pages = htmlFiles.map((file) => {
 const html = readFileSync(file, "utf8");
 return { file, html, doc: parse(html), route: "/" + path.relative(dist, file).replace(/\\/g, "/").replace(/index\.html$/, "") };
});
const sitemapPath = path.join(dist, "sitemap-0.xml");
if (!existsSync(sitemapPath)) fail("sitemap-0.xml missing");
const sitemap = existsSync(sitemapPath) ? readFileSync(sitemapPath, "utf8") : "";
const sitemapUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
if (sitemapUrls.length === 0) fail("Sitemap is empty");
if (sitemapUrls.some((url) => new URL(url).pathname === "/posts/")) fail("Sitemap contains /posts/ index");
const canonicalUrls = new Set();
for (const page of pages) {
 if (page.doc.querySelector('link[rel="canonical"]') && !page.doc.querySelector('link[rel="canonical"]').getAttribute("href").endsWith("/404/")) canonicalUrls.add(page.doc.querySelector('link[rel="canonical"]').getAttribute("href"));
 if (page.doc.querySelector("[hreflang], link[hreflang]")) fail(`hreflang found in ${page.route}`);
}
if (sitemapUrls.length !== canonicalUrls.size) fail(`Sitemap URL count ${sitemapUrls.length} differs from canonical URL count ${canonicalUrls.size}`);
const sitemapSet = new Set(sitemapUrls);
for (const canonical of canonicalUrls) if (!sitemapSet.has(canonical)) fail(`Canonical URL missing from sitemap: ${canonical}`);
const legacyPaths = posts.map((post) => `/posts/${post.id.toLowerCase()}/`).sort();
const expectedLegacy = new Set(legacyPaths);
const actualLegacy = pages.filter((page) => page.route.startsWith("/posts/") && page.route !== "/posts/").map((page) => page.route).sort();
if (actualLegacy.length !== expectedLegacy.size || actualLegacy.some((route) => !expectedLegacy.has(route))) fail(`Legacy route set mismatch: expected ${expectedLegacy.size}, found ${actualLegacy.length}`);
// CI calls check:seo after build. Use rendered prose as the independent oracle:
// sampling the index itself cannot detect missing passages or missing articles.
const searchIndex = JSON.parse(readFileSync(path.join(dist, "search-index.json"), "utf8"));
const articleIndex = new Map(searchIndex.filter(row => row.kind === "post").map(row => [row.url, row.searchText]));
const archive = pages.find(page => page.route === "/archive/").doc;
const archiveText = new Map(archive.querySelectorAll(".archive-item").map(row => [row.getAttribute("data-url"), row.getAttribute("data-search")]));
const diaryPage = pages.find(page => page.route === "/diary/").doc;
const diaryUrls = new Set(searchIndex.filter(row => row.kind === "diary").map(row => row.url));
for (const { id } of await loadDiaryEntries({ rootDir: root })) {
 if (!diaryUrls.has(`/diary/#diary-${id}`) || !diaryPage.querySelector(`#diary-${id}`)) fail(`Missing diary index entry or target: ${id}`);
}
let samples = 0;
let probes = 0;
for (const [url, queries] of searchCases) {
 const prose = pages.find(page => page.route === url)?.doc.querySelector("#article-prose")?.text ?? "";
 for (const query of queries) {
  if (!prose.includes(query)) fail(`${url}: rendered regression example missing: ${query}`);
  for (const [source, text] of [["JSON", articleIndex.get(url)], ["archive", archiveText.get(url)]]) {
   if (!text || !matchesSearchText(text, query) || !highlightSearchText(matchingSearchExcerpt(text, query), query).includes(`<mark class="search-match">${query}</mark>`)) {
    fail(`${url}: ${source} missing match/highlight: ${query}`);
   }
  }
  probes++;
 }
}
for (const post of posts) {
 const canonical = post.data.permalink ? `/${String(post.data.permalink).replace(/^\/+|\/+$/g, "")}/` : post.data.alias ? `/posts/${String(post.data.alias).replace(/^\/+|\/+$/g, "").replace(/^posts\//, "")}/` : `/posts/${post.id}/`;
 const page = pages.find((item) => item.doc.querySelector('link[rel="canonical"]')?.getAttribute("href") === new URL(canonical, "https://asround-blog.pages.dev").href);
 if (!page) { fail(`No built HTML page for source article ${post.file} (${canonical})`); continue; }
 const doc = page.doc;
 for (const selector of ['meta[property="og:image"]','meta[name="twitter:title"]','meta[name="twitter:description"]','script[type="application/ld+json"]']) if (!doc.querySelector(selector)) fail(`${page.route}: missing ${selector}`);
 const og = doc.querySelector('meta[property="og:image"]')?.getAttribute("content");
 if (og) {
  const target = path.join(dist, decodeURIComponent(new URL(og).pathname).replace(/^\//, ""));
  if (!existsSync(target) || !statSync(target).isFile() || path.extname(target).toLowerCase() !== ".png") fail(`${page.route}: OG PNG missing: ${target}`);
 }
 const prose = doc.querySelector("#article-prose");
 if (!prose) { fail(`${page.route}: missing #article-prose`); continue; }
 if (post.data.encrypted) continue;
 const text = articleIndex.get(canonical);
 if (text == null) { fail(`Missing article in search index: ${canonical}`); continue; }
 if (archiveText.get(canonical) !== text) fail(`${canonical}: archive and JSON bodies differ`);
 prose.querySelectorAll(".katex,math,script,style,button,.anchor,pre,[data-pagefind-ignore]").forEach(node => node.replaceWith(" "));
 const paragraphs = prose.querySelectorAll("p, li").map(p => p.text.match(/[\p{Script=Han}]{2,8}|[A-Za-z]{3,}/gu)).filter(Boolean);
 if (!paragraphs.length) { fail(`${canonical}: no readable paragraph samples`); continue; }
 for (const position of [0, 0.5, 1]) {
  const words = paragraphs[Math.floor((paragraphs.length - 1) * position)];
  const term = words[Math.floor((words.length - 1) * position)];
  if (!matchesSearchText(text, term)) fail(`${canonical}: missing rendered sample at ${position * 100}%: ${term}`);
  samples++;
 }
}
console.log(`Search: ${articleIndex.size} indexed articles; ${samples} rendered samples; ${probes} regression queries checked in JSON and archive`);
console.log(`SEO: ${posts.length} source articles; ${actualLegacy.length} legacy routes; ${sitemapUrls.length} sitemap URLs / ${canonicalUrls.size} canonical URLs; ${pages.length} HTML pages`);
if (errors.length) { for (const error of errors) console.error(`ERROR ${error}`); process.exitCode = 1; }
else console.log("PASS SEO contract");
