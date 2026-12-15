import { getImage } from "astro:assets";
import type { APIContext, ImageMetadata } from "astro";
import { site } from "../config";
import { escapeXML, renderFeedContent, xmlCDATA } from "../utils/feed-utils";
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

	let atomFeed = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${escapeXML(toBcp47Lang(site.lang))}">
  <title>${escapeXML(site.title)}</title>
  <subtitle>${escapeXML(site.subtitle || site.description)}</subtitle>
  <link href="${escapeXML(context.site)}" rel="alternate" type="text/html"/>
  <link href="${escapeXML(new URL("atom.xml", context.site))}" rel="self" type="application/atom+xml"/>
  <id>${escapeXML(context.site)}</id>
  <updated>${(posts[0]?.data.updated ?? posts[0]?.data.published ?? new Date()).toISOString()}</updated>
`;

	for (const post of posts) {
		const content = await renderFeedContent(
			post,
			context.site,
			imagesGlob,
			async (src) => (await getImage({ src })).src,
		);
		const postUrl = new URL(getPostUrl(post), context.site).href;

		atomFeed += `
  <entry>
    <title>${escapeXML(post.data.title)}</title>
    <link href="${escapeXML(postUrl)}" rel="alternate" type="text/html"/>
    <id>${escapeXML(postUrl)}</id>
    <published>${post.data.published.toISOString()}</published>
    <updated>${(post.data.updated ?? post.data.published).toISOString()}</updated>
    <summary>${escapeXML(post.data.description || "")}</summary>
    <content type="html">${xmlCDATA(content)}</content>
    <author>
      <name>${escapeXML(site.author)}</name>
    </author>${post.data.category ? `\n    <category term="${escapeXML(post.data.category)}"></category>` : ""}
  </entry>`;
	}

	atomFeed += "\n</feed>";

	return new Response(atomFeed, {
		headers: {
			"Content-Type": "application/atom+xml; charset=utf-8",
		},
	});
}
