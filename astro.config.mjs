import sitemap from "@astrojs/sitemap";
import { unified } from "@astrojs/markdown-remark";
import { pluginCollapsibleSections } from "@expressive-code/plugin-collapsible-sections";
import { pluginLineNumbers } from "@expressive-code/plugin-line-numbers";
import { defineConfig } from "astro/config";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseFrontmatter } from "@astrojs/markdown-remark";
import expressiveCode from "astro-expressive-code";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeComponents from "rehype-components";
import rehypeKatex from "rehype-katex";
import rehypeSlug from "rehype-slug";
import remarkDirective from "remark-directive";
import remarkGithubAdmonitionsToDirectives from "remark-github-admonitions-to-directives";
import remarkMath from "remark-math";
import { pluginCustomCopyButton } from "./src/plugins/expressive-code/custom-copy-button.ts";
import { pluginLanguageBadge } from "./src/plugins/expressive-code/language-badge.ts";
import { AdmonitionComponent } from "./src/plugins/rehype-component-admonition.mjs";
import { BaiduCardComponent } from "./src/plugins/rehype-component-baidu-card.mjs";
import { GithubCardComponent } from "./src/plugins/rehype-component-github-card.mjs";
import { rehypeArticleImages } from "./src/plugins/rehype-article-images.mjs";
import { rehypeImageWidth } from "./src/plugins/rehype-image-width.mjs";
import { rehypeMermaid } from "./src/plugins/rehype-mermaid.mjs";
import { rehypePrintTitle } from "./src/plugins/rehype-print-title.mjs";
import { rehypeWrapTable } from "./src/plugins/rehype-wrap-table.mjs";
import { remarkContent } from "./src/plugins/remark-content.mjs";
import { parseDirectiveNode } from "./src/plugins/remark-directive-rehype.js";
import { remarkMermaid } from "./src/plugins/remark-mermaid.js";

// Site-wide font policy:
//   - Prose/UI: TikTok Sans (ASCII) + 方正黑体 (CJK)
//   - Code blocks & inline code: JetBrains Mono (SIL OFL 1.1) + 方正黑体 (CJK comments)
const TIKTOK_FONT_STACK =
	"'TikTokSans-VariableFont_opsz,slnt,wdth,wght', '方正黑体-简体', sans-serif";
const CODE_FONT_STACK = "'JetBrains Mono', '方正黑体-简体', sans-serif";

function listMarkdownFiles(directory) {
 return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const target = path.join(directory, entry.name);
  return entry.isDirectory() ? listMarkdownFiles(target) : entry.isFile() && entry.name.toLowerCase().endsWith(".md") ? [target] : [];
 });
}
const articleFrontmatter = listMarkdownFiles("./src/content/posts").map((file) => ({
 file,
 data: parseFrontmatter(readFileSync(file, "utf8")).frontmatter,
 slug: path.relative("./src/content/posts", file).replace(/\\/g, "/").replace(/\.md$/i, "").replace(/\/index$/i, "").toLowerCase(),
}));

export default defineConfig({
	site: "https://asround-blog.pages.dev/",
	base: "/",
	trailingSlash: "always",
	output: "static",
	compressHTML: true,
	image: { service: { entrypoint: "./src/utils/article-image-service.mjs" } },
	integrations: [
		expressiveCode({
			themes: ["github-dark-default"],
			plugins: [
				pluginCollapsibleSections(),
				pluginLineNumbers(),
				pluginLanguageBadge(),
				pluginCustomCopyButton(),
			],
			defaultProps: {
				wrap: true,
				showLineNumbers: true,
			},
			frames: {
				// Replaced by the custom copy button in
				// src/plugins/expressive-code/custom-copy-button.ts.
				showCopyToClipboardButton: false,
			},
			styleOverrides: {
				borderRadius: "10px",
				borderWidth: "1px",
				borderColor: "rgba(195, 150, 245, 0.16)",
				// Clear tonal separation from the #0b0b0b prose background.
				codeBackground: "#17171f",
				codeFontFamily: CODE_FONT_STACK,
				codeFontSize: "0.94em",
				codeLineHeight: "1.7",
				codePaddingBlock: "0.9rem",
				codePaddingInline: "1.15rem",
				uiFontFamily: TIKTOK_FONT_STACK,
				uiFontSize: "0.94em",
				gutterForeground: "#5f5a6b",
				gutterHighlightForeground: "#c396f5",
				gutterBorderColor: "rgba(255, 255, 255, 0.08)",
				lineNumbers: {
					foreground: "#5f5a6b",
					highlightForeground: "#c396f5",
				},
				frames: {
					editorBackground: "#17171f",
					terminalBackground: "#17171f",
					editorTabBarBackground: "#121218",
					terminalTitlebarBackground: "#121218",
					editorActiveTabBackground: "#17171f",
					editorActiveTabIndicatorTopColor: "#c396f5",
					editorActiveTabIndicatorBottomColor: "transparent",
					editorTabBarBorderBottomColor: "rgba(255,255,255,0.08)",
					terminalTitlebarBorderBottomColor: "rgba(255,255,255,0.08)",
					frameBoxShadowCssValue:
						"0 18px 40px -28px rgba(0,0,0,0.95), inset 0 1px 0 rgba(255,255,255,0.055)",
					inlineButtonBorder: "rgba(255,255,255,0.12)",
				},
			},
		}),
		sitemap({
			filter: (page) => {
				const url = new URL(page);
				if (url.pathname === "/posts/") return false;
				if (!url.pathname.startsWith("/posts/")) return true;
				const slug = url.pathname.slice("/posts/".length).replace(/\/$/, "");
				if (articleFrontmatter.some(({ slug: sourceSlug, data }) => slug.toLowerCase() === sourceSlug && (data.permalink || data.alias))) return false;
				return true;
			},
		}),
	],
	markdown: {
		processor: unified({
			smartypants: false,
			remarkPlugins: [
				remarkMath,
				remarkContent,
				remarkGithubAdmonitionsToDirectives,
				remarkDirective,
				parseDirectiveNode,
				remarkMermaid,
			],
			rehypePlugins: [
				rehypeKatex,
				rehypeSlug,
				rehypeMermaid,
				rehypeWrapTable,
				rehypeImageWidth,
				rehypeArticleImages,
				rehypePrintTitle,
				[
					rehypeComponents,
					{
						components: {
							github: GithubCardComponent,
							baidu: BaiduCardComponent,
							note: (x, y) => AdmonitionComponent(x, y, "note"),
							tip: (x, y) => AdmonitionComponent(x, y, "tip"),
							important: (x, y) => AdmonitionComponent(x, y, "important"),
							caution: (x, y) => AdmonitionComponent(x, y, "caution"),
							warning: (x, y) => AdmonitionComponent(x, y, "warning"),
						},
					},
				],
				[
					rehypeAutolinkHeadings,
					{
						behavior: "append",
						properties: { className: ["anchor"], "aria-hidden": "true", tabIndex: -1 },
						content: {
							type: "element",
							tagName: "span",
							properties: { className: ["anchor-icon"], "data-pagefind-ignore": true },
							children: [{ type: "text", value: "#" }],
						},
					},
				],
			],
		}),
	},
	vite: {
		build: { assetsInlineLimit: 4096 },
	},
});
