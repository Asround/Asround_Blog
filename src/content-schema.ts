import { z } from "astro/zod";

// 与离线内容检查共用，避免迁移检查和 Astro 收录规则各自维护。
export const postSchema = z.object({
	title: z.string(),
	published: z.date(),
	updated: z.date().optional(),
	draft: z.boolean().optional().default(false),
	description: z.string().optional().default(""),
	image: z.string().optional().default(""),
	coverPosition: z.string().optional().default(""),
	tags: z.array(z.string()).optional().default([]),
	category: z.string().optional().nullable().default(""),
	lang: z.string().optional().default(""),
	pinned: z.boolean().optional().default(false),
	comment: z.boolean().optional().default(true),
	commentId: z.string().trim().min(1).max(200).regex(/^[^\u0000-\u001f\u007f]+$/).optional(),
	priority: z.number().optional(),
	author: z.string().optional().default(""),
	sourceLink: z.string().optional().default(""),
	licenseName: z.string().optional().default(""),
	licenseUrl: z.string().optional().default(""),

	/* Page encryption fields */
	encrypted: z.boolean().optional().refine((value) => value !== true, "Encrypted posts are disabled; remove encrypted: true"),
	password: z.string().optional().default(""),

	/* Posts alias */
	alias: z.string().optional(),

	/* Custom permalink - 自定义固定链接，优先级高于 alias */
	permalink: z.string().optional(),

	/* For internal use */
	prevTitle: z.string().default(""),
	prevSlug: z.string().default(""),
	nextTitle: z.string().default(""),
	nextSlug: z.string().default(""),
});
