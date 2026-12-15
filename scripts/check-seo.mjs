#!/usr/bin/env node
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { parse } from "node-html-parser";
import { parseFrontmatter } from "@astrojs/markdown-remark";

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
 if (!doc.querySelector("#article-prose")) fail(`${page.route}: missing #article-prose`);
}
console.log(`SEO: ${posts.length} source articles; ${actualLegacy.length} legacy routes; ${sitemapUrls.length} sitemap URLs / ${canonicalUrls.size} canonical URLs; ${pages.length} HTML pages`);
if (errors.length) { for (const error of errors) console.error(`ERROR ${error}`); process.exitCode = 1; }
else console.log("PASS SEO contract");
