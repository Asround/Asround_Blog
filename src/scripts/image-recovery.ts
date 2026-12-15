/**
 * Inline image failure recovery.
 *
 * A failed image is wrapped in a small frame and covered by a retry panel.
 * Retrying simply reassigns the current `src` (which keeps any signed query
 * string and `srcset` intact) and gives the network ten seconds to recover.
 */

import { getClientI18n } from "../utils/client-i18n";

const IMAGE_SELECTOR =
	"#post-container .ah-prose img, [data-image-recovery] img";

type RecoveryState = {
	panel: HTMLElement;
	frame?: HTMLElement;
	media?: Element;
	timer?: number;
};

let states = new WeakMap<HTMLImageElement, RecoveryState>();
const timers = new Set<number>();

function stopTimer(state: RecoveryState): void {
	if (state.timer) {
		window.clearTimeout(state.timer);
		timers.delete(state.timer);
		state.timer = undefined;
	}
}

function isRecoverable(image: HTMLImageElement): boolean {
	return image.matches(IMAGE_SELECTOR) && Boolean(image.getAttribute("src"));
}

function recovered(image: HTMLImageElement): void {
	const state = states.get(image);
	if (!state || !image.naturalWidth) return;

	stopTimer(state);
	image.classList.remove("image-load-failed");
	state.panel.remove();
	if (state.frame && state.media) state.frame.replaceWith(state.media);
	states.delete(image);
}

function failed(image: HTMLImageElement): void {
	if (!isRecoverable(image)) return;

	const existing = states.get(image);
	if (existing) {
		stopTimer(existing);
		const retry = existing.panel.querySelector<HTMLButtonElement>("button");
		const status = existing.panel.querySelector<HTMLElement>("[role=status]");
		if (retry) retry.disabled = false;
		if (status) status.textContent = getClientI18n().imageLoadFailed;
		return;
	}

	const t = getClientI18n();
	const panel = document.createElement("span");
	panel.className = "image-recovery-panel";
	panel.setAttribute("data-pagefind-ignore", "all");

	const message = document.createElement("span");
	message.setAttribute("role", "status");
	message.textContent = t.imageLoadFailed;

	const retry = document.createElement("button");
	retry.type = "button";
	retry.className = "image-recovery-retry";
	retry.textContent = t.imageRetry;

	panel.append(message, retry);

	let original: URL | undefined;
	try {
		original = new URL(
			image.dataset.originalSrc || image.currentSrc || image.src,
			location.href,
		);
	} catch {
		// Invalid image URLs can still be retried from their current src.
	}

	if (original && ["http:", "https:"].includes(original.protocol)) {
		const link = document.createElement("a");
		link.href = original.href;
		link.target = "_blank";
		link.rel = "noopener noreferrer";
		link.textContent = t.imageViewOriginal;
		panel.append(link);
	}

	const state: RecoveryState = { panel };
	const wrapper = image.closest<HTMLElement>("[data-image-recovery]");
	if (wrapper) {
		wrapper.append(panel);
	} else {
		const media = image.closest("a") ?? image;
		const rect = image.getBoundingClientRect();
		const width = rect.width || 360;
		const height = rect.height || 160;
		const frame = document.createElement("span");
		frame.className = "image-recovery-frame";
		frame.style.width = `${width}px`;
		frame.style.aspectRatio = `${width} / ${height}`;
		media.before(frame);
		frame.append(media, panel);
		state.frame = frame;
		state.media = media;
	}

	image.classList.add("image-load-failed");
	states.set(image, state);

	retry.addEventListener("click", (event) => {
		event.preventDefault();
		event.stopPropagation();
		if (retry.disabled) return;

		retry.disabled = true;
		message.textContent = t.imageRetrying;
		image.loading = "eager";
		// Reassigning the same source preserves signed URLs and srcset.
		image.src = image.src;

		state.timer = window.setTimeout(() => {
			stopTimer(state);
			retry.disabled = false;
			message.textContent = t.imageLoadTimeout;
		}, 10_000);
		timers.add(state.timer);
	});
}

document.addEventListener(
	"error",
	(event) => {
		if (event.target instanceof HTMLImageElement) failed(event.target);
	},
	true,
);

document.addEventListener(
	"load",
	(event) => {
		if (event.target instanceof HTMLImageElement) recovered(event.target);
	},
	true,
);

function clearTimers(): void {
	for (const timer of timers) window.clearTimeout(timer);
	timers.clear();
}

function init(): void {
	clearTimers();

	// Restore any stale recovery markup before rescanning.
	for (const panel of document.querySelectorAll(".image-recovery-panel")) panel.remove();
	for (const frame of document.querySelectorAll(".image-recovery-frame")) {
		frame.replaceWith(...Array.from(frame.childNodes));
	}
	for (const image of document.querySelectorAll<HTMLImageElement>(IMAGE_SELECTOR)) {
		image.classList.remove("image-load-failed");
	}

	states = new WeakMap();
	for (const image of document.querySelectorAll<HTMLImageElement>(IMAGE_SELECTOR)) {
		if (image.complete && !image.naturalWidth) failed(image);
	}
}

init();

const boundKey = "__asroundImageRecoveryBound";
const flags = window as unknown as Record<string, boolean | undefined>;
if (!flags[boundKey]) {
	flags[boundKey] = true;
	document.addEventListener("astro:page-load", init);
	document.addEventListener("astro:before-swap", clearTimers);
}

export {};
