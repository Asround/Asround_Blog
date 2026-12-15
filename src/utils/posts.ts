import path from "node:path";
import type { ImageMetadata } from "astro";
import { type CollectionEntry, getCollection } from "astro:content";
import getReadingTime from "reading-time";
import { categoryLabel } from "../config";
import { readingSeries } from "../data/reading-series";

export type PostEntry = CollectionEntry<"posts">;

const postImages = import.meta.glob<ImageMetadata>(
	"/src/content/posts/**/*.{png,jpg,jpeg,webp,gif,avif}",
	{ import: "default" },
);

export function removeFileExtension(id: string): string {
	return id.replace(/\.(md|mdx|markdown)$/i, "");
}

export function hasCustomPermalink(post: Pick<PostEntry, "data">): boolean {
	return Boolean(post.data.permalink && post.data.permalink.trim().length > 0);
}

/**
 * Canonical post URL — preserves 100% of Asround_blog's existing URLs:
 * - Posts with frontmatter `permalink: "STA"` -> `/STA/`
 * - Posts with `alias` -> `/posts/${alias}/`
 * - Otherwise -> `/posts/${slug}/`
 */
export function getPostUrl(post: Pick<PostEntry, "id" | "data">): string {
	if (post.data.permalink && post.data.permalink.trim()) {
		const slug = post.data.permalink.trim().replace(/^\/+|\/+$/g, "");
		return `/${slug}/`;
	}
	if (post.data.alias && post.data.alias.trim()) {
		const alias = post.data.alias.trim().replace(/^\/+|\/+$/g, "").replace(/^posts\//, "");
		return `/posts/${alias}/`;
	}
	return `/posts/${removeFileExtension(post.id)}/`;
}

export function getCommentTerm(canonicalPath: string, commentId?: string): string {
	if (commentId?.trim()) return commentId.trim();
	const clean = decodeURIComponent(canonicalPath.split(/[?#]/, 1)[0]).replace(/^\/+|\/+$/g, "");
	return clean ? `/${clean}/` : "/";
}

export function estimateReadingStats(body = ""): { words: number; minutes: number } {
	const stripped = body
		.replace(/```[\s\S]*?```/g, " ")
		.replace(/`[^`]*`/g, " ")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/[#>*_~|-]/g, " ");
	const cjkPattern =
		/[\u4e00-\u9fa5\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af\u3000-\u303f\uff00-\uffef]/g;
	const cjkMatches = stripped.match(cjkPattern);
	const cjkCount = cjkMatches ? cjkMatches.length : 0;
	const nonCjkStats = getReadingTime(stripped.replace(cjkPattern, " "));
	const words = nonCjkStats.words + cjkCount;
	const minutes = Math.max(1, Math.round(nonCjkStats.words / 200 + cjkCount / 400));
	return { words, minutes };
}

export async function resolvePostCover(post: PostEntry): Promise<ImageMetadata | undefined> {
	const raw = post.data.image?.trim();
	if (!raw || raw.startsWith("/") || /^https?:/i.test(raw)) return undefined;
	if (!post.filePath) return undefined;
	const normalized = post.filePath.replace(/\\/g, "/");
	const idx = normalized.indexOf("/src/content/");
	const relFile = idx >= 0 ? normalized.slice(idx) : "/" + normalized.replace(/^\.\//, "");
	const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(relFile), raw));
	const loader = postImages[resolved];
	if (!loader) return undefined;
	return await loader();
}

export async function getRawPosts(): Promise<PostEntry[]> {
	return await getCollection("posts", ({ data }) => {
		return import.meta.env.PROD ? data.draft !== true : true;
	});
}

/** Pinned-first sorting (for Archive / Featured). */
export async function getSortedPosts(): Promise<PostEntry[]> {
	const all = await getRawPosts();
	const sorted = [...all].sort((a, b) => {
		if (a.data.pinned && !b.data.pinned) return -1;
		if (!a.data.pinned && b.data.pinned) return 1;
		if (a.data.pinned && b.data.pinned) {
			const pa = a.data.priority;
			const pb = b.data.priority;
			if (pa !== undefined && pb !== undefined && pa !== pb) return pa - pb;
			if (pa !== undefined && pb === undefined) return -1;
			if (pa === undefined && pb !== undefined) return 1;
		}
		return b.data.published.getTime() - a.data.published.getTime();
	});

	for (let i = 1; i < sorted.length; i++) {
		sorted[i].data.nextSlug = sorted[i - 1].id;
		sorted[i].data.nextTitle = sorted[i - 1].data.title;
	}
	for (let i = 0; i < sorted.length - 1; i++) {
		sorted[i].data.prevSlug = sorted[i + 1].id;
		sorted[i].data.prevTitle = sorted[i + 1].data.title;
	}
	return sorted;
}

/** Pure chronological descending (for Latest Posts & Feeds). */
export async function getChronologicalPosts(): Promise<PostEntry[]> {
	const all = await getRawPosts();
	return [...all].sort(
		(a, b) =>
			b.data.published.getTime() - a.data.published.getTime() ||
			a.id.localeCompare(b.id),
	);
}

export async function getFeedPosts(): Promise<PostEntry[]> {
	const all = await getRawPosts();
	return all
		.filter((p) => !p.data.draft && !p.data.encrypted)
		.sort(
			(a, b) =>
				b.data.published.getTime() - a.data.published.getTime() ||
				a.id.localeCompare(b.id),
		);
}

export interface CategoryGroup {
	key: string;
	label: string;
	count: number;
	url: string;
	posts: PostEntry[];
}

export async function getCategoriesWithPosts(): Promise<CategoryGroup[]> {
	const posts = await getChronologicalPosts();
	const map = new Map<string, PostEntry[]>();
	for (const p of posts) {
		const key = p.data.category?.trim() || "Uncategorized";
		const list = map.get(key) ?? [];
		list.push(p);
		map.set(key, list);
	}
	const preferredOrder = [
		"Learning Resource Sharing",
		"Tutorial",
		"数学巧思",
		"Random Notes",
	];
	const keys = [...map.keys()].sort((a, b) => {
		const ia = preferredOrder.indexOf(a);
		const ib = preferredOrder.indexOf(b);
		if (ia !== -1 && ib !== -1) return ia - ib;
		if (ia !== -1) return -1;
		if (ib !== -1) return 1;
		return a.localeCompare(b);
	});
	return keys.map((key) => {
		const groupPosts = map.get(key)!;
		return {
			key,
			label: categoryLabel(key),
			count: groupPosts.length,
			url: `/archive/?category=${encodeURIComponent(key)}`,
			posts: groupPosts,
		};
	});
}

export interface TagCount {
	name: string;
	count: number;
	url: string;
}

export async function getTagsWithCount(): Promise<TagCount[]> {
	const posts = await getRawPosts();
	const counts = new Map<string, number>();
	for (const p of posts) {
		for (const t of p.data.tags ?? []) {
			counts.set(t, (counts.get(t) ?? 0) + 1);
		}
	}
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.map(([name, count]) => ({
			name,
			count,
			url: `/archive/?tag=${encodeURIComponent(name)}`,
		}));
}

export interface SeriesResolved {
	index: number;
	id: string;
	title: string;
	posts: { entry: PostEntry; url: string }[];
}

export async function getAllSeries(): Promise<SeriesResolved[]> {
	const all = await getRawPosts();
	const byId = new Map(all.map((p) => [removeFileExtension(p.id).toLowerCase(), p]));
	return readingSeries.map((s, idx) => {
		const resolved = s.posts
			.map((pid) => byId.get(pid.toLowerCase()))
			.filter((p): p is PostEntry => Boolean(p) && !p!.data.draft && !p!.data.encrypted)
			.map((entry) => ({ entry, url: getPostUrl(entry) }));
		return {
			index: idx + 1,
			id: `series-${idx + 1}`,
			title: s.title,
			posts: resolved,
		};
	});
}

export async function getSeriesForPost(postId: string): Promise<SeriesResolved | undefined> {
	const clean = removeFileExtension(postId).toLowerCase();
	const seriesList = await getAllSeries();
	return seriesList.find((s) =>
		s.posts.some((p) => removeFileExtension(p.entry.id).toLowerCase() === clean),
	);
}

export async function getSiteTotals(): Promise<{
	postCount: number;
	totalWords: number;
	seriesCount: number;
	categoryCount: number;
}> {
	const posts = await getRawPosts();
	let totalWords = 0;
	for (const p of posts) {
		totalWords += estimateReadingStats(p.body ?? "").words;
	}
	const cats = new Set(posts.map((p) => p.data.category?.trim()).filter(Boolean));
	return {
		postCount: posts.length,
		totalWords,
		seriesCount: readingSeries.length,
		categoryCount: cats.size,
	};
}
