import type { APIRoute } from "astro";
import { translateCategoryLabel as categoryLabel } from "../i18n/translation";
import { cleanSearchText } from "../utils/search-utils";
import { formatDateCN } from "../utils/date-utils";
import { getChronologicalPosts, getPostUrl, removeFileExtension } from "../utils/posts";

const EXCERPT_LENGTH = 400;
const SEARCH_TEXT_LENGTH = 3000;

export const GET: APIRoute = async () => {
	const posts = await getChronologicalPosts();
	const items = posts
		.filter((p) => !p.data.draft && !p.data.encrypted)
		.map((p) => {
			const id = removeFileExtension(p.id);
			const url = getPostUrl(p);
			const paths = new Set<string>([url, `/posts/${id}/`]);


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
