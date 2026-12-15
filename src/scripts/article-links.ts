/**
 * Per-section permalinks for article headings.
 *
 * Each heading receives a small copy button. Clicking its existing anchor
 * updates the URL hash through history.replaceState so reading the article
 * does not fill the browser history with section entries.
 */

import { chapterUrl, updateChapterUrl } from "../utils/article-links";
import { getClientI18n } from "../utils/client-i18n";
import { copyText } from "../utils/clipboard";

const PROSE_SELECTOR = "#post-container .ah-prose";
const HEADING_SELECTOR = `${PROSE_SELECTOR} :is(h1,h2,h3,h4,h5,h6)[id]`;
const COPY_ICON =
	'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11 4"/><path d="M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 0 0 7.07 7.07L13 19"/></svg>';

const timers = new Set<number>();

function init(): void {
	for (const heading of document.querySelectorAll<HTMLElement>(HEADING_SELECTOR)) {
		heading.querySelector(".anchor")?.setAttribute("data-pagefind-ignore", "all");
		if (heading.querySelector(".chapter-copy")) continue;

		const t = getClientI18n();
		const button = document.createElement("button");
		button.type = "button";
		button.className = "chapter-copy";
		button.setAttribute("aria-label", t.copySectionLink);
		button.setAttribute("title", t.copySectionLink);
		button.setAttribute("data-pagefind-ignore", "all");
		button.innerHTML = COPY_ICON;
		heading.append(button);
	}
}

document.addEventListener("click", async (event) => {
	if (
		event.button !== 0 ||
		event.metaKey ||
		event.ctrlKey ||
		event.shiftKey ||
		event.altKey
	) {
		return;
	}

	const target = event.target instanceof Element ? event.target : null;
	const button = target?.closest<HTMLButtonElement>(`${PROSE_SELECTOR} .chapter-copy`);
	const anchor = target?.closest<HTMLAnchorElement>(`${PROSE_SELECTOR} .anchor`);
	const heading = (button ?? anchor)?.closest<HTMLElement>("[id]");
	if (!heading?.id) return;

	event.preventDefault();

	if (button) {
		event.stopPropagation();
		try {
			await copyText(chapterUrl(heading.id));
			button.dataset.state = "copied";
		} catch {
			button.dataset.state = "failed";
		}
		if (!button.isConnected) return;

		const t = getClientI18n();
		const isCopied = button.dataset.state === "copied";
		button.dataset.stateLabel = isCopied ? t.codeCopiedLabel : t.copySectionFail;
		button.setAttribute(
			"aria-label",
			isCopied ? t.copySectionSuccess : t.copySectionFail,
		);

		const timer = window.setTimeout(() => {
			delete button.dataset.state;
			delete button.dataset.stateLabel;
			button.setAttribute("aria-label", t.copySectionLink);
			timers.delete(timer);
		}, 2000);
		timers.add(timer);
		return;
	}

	updateChapterUrl(heading.id);
	heading.scrollIntoView({ behavior: "smooth", block: "start" });
});

init();
document.addEventListener("astro:page-load", init);
