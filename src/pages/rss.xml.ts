import { getImage } from "astro:assets";
import type { RSSFeedItem } from "@astrojs/rss";
import rss from "@astrojs/rss";
import type { APIContext, ImageMetadata } from "astro";
import { site } from "../config";
import { renderFeedContent } from "../utils/feed-utils";
import { toBcp47Lang } from "../utils/language-utils";
import { getFeedPosts, getPostUrl } from "../utils/posts";

const imagesGlob = {
	...import.meta.glob<{ default: ImageMetadata }>(
		"/src/content/**/*.{jpeg,jpg,png,gif,webp,avif,tiff,tif}",
	),
	...import.meta.glob<{ default: string }>("/src/content/**/*.svg", { query: "?url" }),
};

export async function GET(context: APIContext) {
	if (!context.site) {
		throw new Error("site not set");
	}
	const posts = await getFeedPosts();
	const items: RSSFeedItem[] = [];

	for (const post of posts) {
		const content = await renderFeedContent(
			post,
			context.site,
			imagesGlob,
			async (src) => (await getImage({ src })).src,
		);
		items.push({
			title: post.data.title,
			description: post.data.description,
			pubDate: post.data.published,
			link: getPostUrl(post),
			content,
		});
	}

	return rss({
		title: site.title,
		description: site.subtitle || site.description,
		site: context.site,
		items,
		customData: `<language>${toBcp47Lang(site.lang).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;")}</language>`,
	});
}
