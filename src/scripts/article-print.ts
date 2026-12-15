/**
 * Article print preparation.
 *
 * Browsers are unreliable at printing lazy-loaded images and collapsed
 * disclosure blocks. Before printing we expand every <details>, force images
 * to load eagerly, and swap in the print-friendly source when the image
 * pipeline provides one.
 */

import { getClientI18n } from "../utils/client-i18n";

const ARTICLE_SELECTOR = "#post-container .ah-prose";
const IMAGE_SELECTOR =
	"#post-container .ah-prose img, #post-container .article-cover-wrap img";
const PRINT_TIMEOUT = 20_000;

type SavedAttributes = Record<string, string | null>;
type PrintState = {
	opened: HTMLDetailsElement[];
	sources: Map<HTMLImageElement, SavedAttributes>;
};

const state: PrintState = {
	opened: [],
	sources: new Map(),
};

let busy = false;
let notice: HTMLElement | undefined;

const getArticleRoot = (): HTMLElement | null =>
	document.querySelector<HTMLElement>(ARTICLE_SELECTOR);

const findArticleImages = (): HTMLImageElement[] =>
	Array.from(document.querySelectorAll<HTMLImageElement>(IMAGE_SELECTOR));

function prepare(): void {
	const root = getArticleRoot();
	if (!root) return;

	for (const details of root.querySelectorAll<HTMLDetailsElement>("details:not([open])")) {
		state.opened.push(details);
		details.open = true;
	}

	for (const image of findArticleImages()) {
		if (!state.sources.has(image)) {
			const attributes: SavedAttributes = {};
			for (const key of ["src", "srcset", "sizes", "loading"]) {
				attributes[key] = image.getAttribute(key);
			}
			state.sources.set(image, attributes);
		}

		image.loading = "eager";
		if (image.dataset.printSrc) {
			image.removeAttribute("srcset");
			image.removeAttribute("sizes");
			image.src = image.dataset.printSrc;
		}
	}
}

function restore(): void {
	for (const details of state.opened) details.open = false;
	state.opened = [];

	for (const [image, attributes] of state.sources) {
		for (const [key, value] of Object.entries(attributes)) {
			if (value === null) image.removeAttribute(key);
			else image.setAttribute(key, value);
		}
	}
	state.sources.clear();
}

function dismissNotice(): void {
	notice?.remove();
	notice = undefined;
}

function showNotice(): void {
	dismissNotice();
	const message = document.createElement("p");
	message.className = "article-print-notice";
	message.setAttribute("role", "status");
	message.setAttribute("data-pagefind-ignore", "all");
	message.textContent = getClientI18n().printImagesNotReady;
	document.body.append(message);
	notice = message;
}

async function waitForPrintResources(): Promise<void> {
	let timer = 0;
	const fontsReady = document.fonts?.ready ?? Promise.resolve();
	const images = findArticleImages().map((image) => image.decode());

	try {
		await Promise.race([
			Promise.all([fontsReady, ...images]),
			new Promise<never>((_, reject) => {
				timer = window.setTimeout(
					() => reject(new Error("Print resources timed out")),
					PRINT_TIMEOUT,
				);
			}),
		]);
	} finally {
		window.clearTimeout(timer);
	}
}

async function printArticle(button?: HTMLButtonElement): Promise<void> {
	const article = getArticleRoot();
	if (!article || busy) return;

	busy = true;
	dismissNotice();

	const wasDisabled = button?.disabled ?? false;
	if (button) {
		button.disabled = true;
		button.setAttribute("aria-busy", "true");
	}

	try {
		prepare();
		await waitForPrintResources();
		if (article.isConnected) window.print();
	} catch {
		if (article.isConnected) showNotice();
	} finally {
		restore();
		busy = false;
		if (button?.isConnected) {
			button.disabled = wasDisabled;
			button.removeAttribute("aria-busy");
		}
	}
}

window.addEventListener("beforeprint", prepare);
window.addEventListener("afterprint", restore);

document.addEventListener("click", (event) => {
	const target = event.target instanceof Element ? event.target : null;
	const button = target?.closest<HTMLButtonElement>("[data-print-article]");
	if (!button || !getArticleRoot()) return;
	event.preventDefault();
	void printArticle(button);
});

document.addEventListener("keydown", (event) => {
	if (
		(event.ctrlKey || event.metaKey) &&
		!event.altKey &&
		event.key.toLowerCase() === "p" &&
		getArticleRoot()
	) {
		event.preventDefault();
		void printArticle();
	}
});

export {};
