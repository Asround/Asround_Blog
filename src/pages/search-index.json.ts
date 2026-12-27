import type { APIRoute } from "astro";
import I18nKey from "../i18n/i18nKey";
import { i18n, translateCategoryLabel as categoryLabel } from "../i18n/translation";
import { formatDateCN } from "../utils/date-utils";
import { loadDiaryEntries } from "../utils/diary-loader";
import { loadReadingExcerpts } from "../utils/excerpts-loader";
import { getChronologicalPosts, getPostUrl, removeFileExtension } from "../utils/posts";
import { loadLearningResources, type ResourceCategory } from "../utils/resources-loader";
import {
	buildDiarySearchItems,
	buildExcerptSearchItems,
	buildResourceSearchItems,
	cleanSearchText,
	type SearchIndexItem,
} from "../utils/search-utils";

const EXCERPT_LENGTH = 400;
const DIARY_PAGE_LIMIT = 30;

export const GET: APIRoute = async () => {
	const [posts, excerptsData, resourcesData, diaryEntries] = await Promise.all([
		getChronologicalPosts(),
		loadReadingExcerpts(),
		loadLearningResources(),
		loadDiaryEntries(),
	]);

	const postItems: SearchIndexItem[] = posts
		.filter((p) => !p.data.draft && !p.data.encrypted)
		.map((p) => {
			const id = removeFileExtension(p.id);
			const url = getPostUrl(p);
			const paths = new Set<string>([url, `/posts/${id}/`]);

			const alias = p.data.alias?.trim().replace(/^\/+|\/+$/g, "").replace(/^posts\//, "");
			if (alias) paths.add(`/posts/${alias}/`);

			const plainText = cleanSearchText(p.body ?? "");
			const date = formatDateCN(p.data.published);

			return {
				kind: "post",
				id,
				url,
				paths: [...paths],
				title: p.data.title,
				description: p.data.description || "",
				category: categoryLabel(p.data.category),
				categoryRaw: p.data.category || "",
				meta: date,
				tags: p.data.tags || [],
				date,
				excerpt: plainText.slice(0, EXCERPT_LENGTH),
				searchText: plainText,
			};
		});

	const resourceCategoryLabels: Record<ResourceCategory, string> = {
		course: i18n(I18nKey.resourcesCategoryCourse),
		book: i18n(I18nKey.resourcesCategoryBook),
		article: i18n(I18nKey.resourcesCategoryArticle),
	};

	const resourceItems = buildResourceSearchItems(
		resourcesData.items,
		i18n(I18nKey.resources),
		resourceCategoryLabels,
	);
	const excerptItems = buildExcerptSearchItems(
		excerptsData.items,
		i18n(I18nKey.excerpts),
	);
	const diaryItems = buildDiarySearchItems(
		diaryEntries.slice(0, DIARY_PAGE_LIMIT),
		i18n(I18nKey.diary),
	);

	const items: SearchIndexItem[] = [
		...postItems,
		...resourceItems,
		...excerptItems,
		...diaryItems,
	];

	return new Response(JSON.stringify(items), {
		headers: { "Content-Type": "application/json; charset=utf-8" },
	});
};
