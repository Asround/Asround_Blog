/**
 * Fancybox 5/6 image lightbox + site-wide code-block wiring.
 *
 * Restores the original blog behaviour:
 *   • Article page — cover + every prose image share one `article-gallery`:
 *     click any image and swipe through all of them (`3 / 13`), with thumbs,
 *     zoom, 1:1, slideshow, fullscreen, rotate, flip and keyboard navigation.
 *   • Album detail — `.photo-gallery a[data-fancybox]` grouped by their
 *     `data-fancybox` value (e.g. `album-<id>`), finite carousel, preload 2.
 *   • Diary — `[data-diary-gallery] a[data-fancybox]`, grouped per diary entry.
 *
 * Legacy `data-pswp-*` markup from the PhotoSwipe era is intercepted in the
 * capture phase so only Fancybox opens (no double lightbox), without having to
 * touch BaseLayout.astro.
 *
 * Also owns the one-time delegated `.copy-btn` handler and code-block folding,
 * because BaseLayout imports this module and `mermaid-init.ts` only.
 *
 * SPA: bind on `astro:page-load`, unbind/close on `astro:before-swap`.
 */

import "@fancyapps/ui/dist/fancybox/fancybox.css";
import { Fancybox } from "@fancyapps/ui";

import { copyText } from "../utils/clipboard";
import { destroyCodeCollapse, initCodeCollapse } from "./code-collapse.js";

const ALBUM_SELECTOR = ".photo-gallery a[data-fancybox]";
const DIARY_SELECTOR = "[data-diary-gallery] a[data-fancybox]";
const LEGACY_LINK_SELECTOR =
	".photos-section a[data-pswp-width], .photo-gallery a[data-pswp-width], .diary-images a[data-pswp-width]";

const COMMON_OPTIONS = {
	theme: "dark" as const,
	dragToClose: true,
	hideScrollbar: true,
	keyboard: {
		Escape: "close" as const,
		Delete: "close" as const,
		Backspace: "close" as const,
		PageUp: "next" as const,
		PageDown: "prev" as const,
		ArrowUp: "next" as const,
		ArrowDown: "prev" as const,
		ArrowRight: "next" as const,
		ArrowLeft: "prev" as const,
	},
	Carousel: {
		transition: "slide" as const,
		infinite: true,
		Lazyload: { preload: 3 },
		Panzoom: { maxScale: 3, minScale: 1 },
		Thumbs: { showOnStart: true, type: "modern" as const },
		Toolbar: {
			absolute: true,
			display: {
				left: ["counter"],
				middle: [
					"zoomIn",
					"zoomOut",
					"toggle1to1",
					"rotateCCW",
					"rotateCW",
					"flipX",
					"flipY",
				],
				right: ["toggleFull", "autoplay", "fullscreen", "thumbs", "close"],
			},
		},
	},
};

const ALBUM_OPTIONS = {
	...COMMON_OPTIONS,
	Carousel: {
		...COMMON_OPTIONS.Carousel,
		infinite: false,
		Lazyload: { preload: 2 },
	},
};

const ARTICLE_OPTIONS = {
	...COMMON_OPTIONS,
	groupAll: true,
	Carousel: {
		...COMMON_OPTIONS.Carousel,
		infinite: true,
	},
};

const DIARY_OPTIONS = {
	...ALBUM_OPTIONS,
	Carousel: {
		...ALBUM_OPTIONS.Carousel,
		infinite: false,
	},
};

let boundSelectors: string[] = [];
let bound = false;
let pageListenersBound = false;
let lightboxListenersBound = false;
const copyTimers = new Set<number>();

/* ------------------------------------------------------------------------- */
/* Article gallery                                                            */
/* ------------------------------------------------------------------------- */

function isEmojiImage(img: HTMLImageElement): boolean {
	const alt = img.getAttribute("alt") ?? "";
	const src = img.getAttribute("src") ?? "";
	return (
		img.classList.contains("emoji") ||
		/^:[^\s:]+:$/.test(alt) ||
		src.startsWith("data:image/svg") ||
		src.includes("emoji")
	);
}

function isGalleryEligible(img: HTMLImageElement): boolean {
	if (!img.isConnected) return false;
	if (img.closest("a")) return false;
	if (img.matches(".no-fancybox, [data-no-fancybox], .katex img")) return false;
	if (img.closest(".katex, .no-fancybox, [data-no-fancybox]")) return false;
	if (isEmojiImage(img)) return false;

	const explicitWidth = Number.parseInt(img.getAttribute("width") ?? "", 10);
	const displayWidth = Math.min(
		explicitWidth || Number.POSITIVE_INFINITY,
		img.naturalWidth || Number.POSITIVE_INFINITY,
	);
	if (displayWidth < 48) return false;

	const src = img.getAttribute("src") ?? "";
	return src.length > 0;
}

function collectArticleImages(): HTMLImageElement[] {
	const root =
		document.querySelector<HTMLElement>("[data-article-content]") ??
		document.querySelector<HTMLElement>("#article-content");
	if (!root) return [];

	return Array.from(
		root.querySelectorAll<HTMLImageElement>(".article-cover-img, #article-prose img"),
	).filter(isGalleryEligible);
}

/* ------------------------------------------------------------------------- */
/* Legacy (PhotoSwipe-era) galleries                                          */
/* ------------------------------------------------------------------------- */

function legacyGroupFor(link: HTMLAnchorElement): HTMLAnchorElement[] {
	const fancyboxGroup = link.getAttribute("data-fancybox");
	if (fancyboxGroup) {
		return Array.from(
			document.querySelectorAll<HTMLAnchorElement>(
				`a[data-fancybox="${CSS.escape(fancyboxGroup)}"][data-pswp-width]`,
			),
		);
	}

	const container =
		link.closest<HTMLElement>(".photos-section") ??
		link.closest<HTMLElement>(".photo-gallery") ??
		link.closest<HTMLElement>(".diary-images") ??
		link.closest<HTMLElement>("[data-diary-gallery]");
	if (!container) return [link];

	return Array.from(container.querySelectorAll<HTMLAnchorElement>("a[data-pswp-width]"));
}

function openLegacyGallery(link: HTMLAnchorElement) {
	const group = legacyGroupFor(link);
	if (group.length === 0) return;
	const startIndex = Math.max(0, group.indexOf(link));

	Fancybox.fromNodes(group, { ...ALBUM_OPTIONS, startIndex });
}

function openArticleGallery(images: HTMLImageElement[], clicked: HTMLImageElement) {
	const startIndex = Math.max(0, images.indexOf(clicked));
	// Use the recovered/original source so the lightbox opens the full-size
	// asset instead of the responsive inline rendition.
	const slides = images.map((img) => ({
		src:
			img.dataset.originalSrc ??
			img.dataset.src ??
			img.getAttribute("src") ??
			img.currentSrc,
		thumbSrc: img.currentSrc || img.getAttribute("src") || undefined,
		alt: img.getAttribute("alt") ?? undefined,
		triggerEl: img,
	}));

	Fancybox.show(slides, { ...ARTICLE_OPTIONS, startIndex });
}

/* ------------------------------------------------------------------------- */
/* Delegated click handling                                                   */
/* ------------------------------------------------------------------------- */

function onLightboxClick(event: MouseEvent) {
	const target = event.target;
	if (!(target instanceof Element)) return;

	// Fancybox only rewrites the src of content images, so the legacy PhotoSwipe
	// handlers must be suppressed before they reach the link/target.
	const legacyLink = target.closest<HTMLAnchorElement>(LEGACY_LINK_SELECTOR);
	if (legacyLink) {
		event.preventDefault();
		event.stopPropagation();
		openLegacyGallery(legacyLink);
		return;
	}

	const articleImage = target.closest<HTMLImageElement>(
		"[data-article-content] .article-cover-img, [data-article-content] #article-prose img, #article-content #article-prose img",
	);
	if (!articleImage) return;

	if (!isGalleryEligible(articleImage)) return;

	event.preventDefault();
	event.stopPropagation();

	const gallery = collectArticleImages();
	if (gallery.length === 0) return;
	openArticleGallery(gallery, articleImage);
}

/* ------------------------------------------------------------------------- */
/* Copy button (event delegation, survives SPA swaps)                         */
/* ------------------------------------------------------------------------- */

function codeTextFor(button: Element): string {
	const frame = button.closest(".frame");
	const codeEl = frame?.querySelector("pre code");
	if (!codeEl) return "";

	const lines = Array.from(codeEl.querySelectorAll(".ec-line"));
	if (lines.length > 0) {
		// Read `.code` per line: `textContent` on the whole block would merge
		// every gutter number into the copied text.
		return lines
			.map((line) => line.querySelector(".code")?.textContent ?? "")
			.join("\n")
			.replace(/\n+$/, "");
	}

	const clone = codeEl.cloneNode(true) as HTMLElement;
	clone.querySelectorAll(".gutter, .copy-btn").forEach((node) => node.remove());
	return (clone.textContent ?? "").replace(/\n+$/, "");
}

function showCopiedState(button: HTMLButtonElement) {
	button.classList.add("success");
	button.setAttribute("aria-label", "已复制");
	const timer = window.setTimeout(() => {
		button.classList.remove("success");
		button.setAttribute("aria-label", "复制代码");
		copyTimers.delete(timer);
	}, 2000);
	copyTimers.add(timer);
}

async function onCopyClick(event: MouseEvent) {
	const target = event.target;
	if (!(target instanceof Element)) return;
	const button = target.closest<HTMLButtonElement>(".copy-btn");
	if (!button) return;

	event.preventDefault();
	event.stopPropagation();

	const text = codeTextFor(button);
	if (!text) return;

	try {
		await copyText(text);
		showCopiedState(button);
	} catch {
		// Clipboard can be blocked entirely; leave the icon untouched.
	}
}

function bindLightboxListeners() {
	if (lightboxListenersBound) return;
	lightboxListenersBound = true;

	document.addEventListener("click", onLightboxClick, true);
	document.addEventListener("click", onCopyClick);
}

/* ------------------------------------------------------------------------- */
/* Bind / cleanup                                                             */
/* ------------------------------------------------------------------------- */

function bindFancybox() {
	if (bound) {
		initCodeCollapse();
		return;
	}

	bound = true;
	bindLightboxListeners();
	initCodeCollapse();

	if (document.querySelector(".photo-gallery a[data-fancybox]")) {
		Fancybox.bind(ALBUM_SELECTOR, ALBUM_OPTIONS);
		boundSelectors.push(ALBUM_SELECTOR);
	}

	if (document.querySelector("[data-diary-gallery] a[data-fancybox]")) {
		Fancybox.bind(DIARY_SELECTOR, DIARY_OPTIONS);
		boundSelectors.push(DIARY_SELECTOR);
	}

	// Any other declarative Fancybox trigger on the page still works.
	// (Skipped when album/diary groups are present so their options win.)
	if (boundSelectors.length === 0 && document.querySelector("[data-fancybox]")) {
		Fancybox.bind("[data-fancybox]", ALBUM_OPTIONS);
		boundSelectors.push("[data-fancybox]");
	}
}

function cleanup() {
	copyTimers.forEach((timer) => window.clearTimeout(timer));
	copyTimers.clear();

	destroyCodeCollapse();

	boundSelectors.forEach((selector) => {
		try {
			Fancybox.unbind(selector);
		} catch {
			// Selector was never bound in this document.
		}
	});
	boundSelectors = [];
	bound = false;

	try {
		Fancybox.close();
		Fancybox.destroy();
	} catch {
		// Nothing was open.
	}
}

function bindPageListeners() {
	if (pageListenersBound) return;
	pageListenersBound = true;

	document.addEventListener("astro:page-load", bindFancybox);
	document.addEventListener("astro:before-swap", cleanup);

	// Plain static navigations never emit `astro:page-load`; boot manually.
	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", bindFancybox, { once: true });
	} else {
		bindFancybox();
	}
}

bindPageListeners();
