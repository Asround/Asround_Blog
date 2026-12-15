import type { APIRoute } from "astro";
import { translateCategoryLabel as categoryLabel } from "../i18n/translation";
import { formatDateCN } from "../utils/date-utils";
import { getChronologicalPosts, getPostUrl, removeFileExtension } from "../utils/posts";

const EXCERPT_LENGTH = 400;
const SEARCH_TEXT_LENGTH = 3000;

/** Strip Markdown/HTML/LaTeX noise while keeping a readable plain-text search body. */
function cleanSearchText(body: string): string {
	return body
		.replace(/```[\s\S]*?```/g, " ")
		.replace(/~~~[\s\S]*?~~~/g, " ")
		.replace(/\$\$[\s\S]*?\$\$/g, " ")
		.replace(/\$(?:\\.|[^$\n\\])+\$/g, " ")
		.replace(/\\(?:begin|end)\{[^}]*\}/g, " ")
		.replace(/\\[a-zA-Z]+/g, " ")
		.replace(/`[^`]*`/g, " ")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/<[^>]+>/g, " ")
		.replace(/&(?:nbsp|amp|lt|gt|quot|#39);/gi, " ")
		.replace(/[#>*_`~|{}^\\-]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

/** Original-case source folder, e.g. 2026-10-02_STA for 2026-10-02_STA/index.md. */
function sourceFolder(filePath: string | undefined): string {
	if (!filePath) return "";
	const normalized = filePath.replace(/\\/g, "/");
	const match = normalized.match(/src\/content\/posts\/(.+?)(?:\/[Ii]ndex)?\.(?:md|mdx)$/);
	return match?.[1] ?? "";
}

export const GET: APIRoute = async () => {
	const posts = await getChronologicalPosts();
	const items = posts
		.filter((p) => !p.data.draft && !p.data.encrypted)
		.map((p) => {
			const id = removeFileExtension(p.id);
			const url = getPostUrl(p);
			const paths = new Set<string>([url, `/posts/${id}/`]);

			const folder = sourceFolder(p.filePath);
			if (folder && folder !== id) paths.add(`/posts/${folder}/`);

			const alias = p.data.alias?.trim().replace(/^\/+|\/+$/g, "").replace(/^posts\//, "");
			if (alias) paths.add(`/posts/${alias}/`);

			const plainText = cleanSearchText(p.body ?? "");

			return {
				id,
				url,
				paths: [...paths],
				title: p.data.title,
				description: p.data.description || "",
				category: categoryLabel(p.data.category),
				categoryRaw: p.data.category || "",
				tags: p.data.tags || [],
				date: formatDateCN(p.data.published),
				excerpt: plainText.slice(0, EXCERPT_LENGTH),
				searchText: plainText.slice(0, SEARCH_TEXT_LENGTH),
			};
		});

	return new Response(JSON.stringify(items), {
		headers: { "Content-Type": "application/json; charset=utf-8" },
	});
};
