import { getClientI18n } from "../utils/client-i18n";
import { searchPattern } from "../utils/search-utils";

interface HighlightState {
	marks: HTMLElement[];
	panel?: HTMLElement;
	targetCard?: HTMLElement;
	timer: number;
}

const state: HighlightState = ((window as any).__asroundSearchHighlights ??= {
	marks: [],
	panel: undefined,
	targetCard: undefined,
	timer: 0,
});

const STYLE_ID = "article-search-highlight-style";
const COLLECTION_CARD_SELECTOR =
	"[data-excerpt-card], [data-resource-card], [data-diary-card]";

function ensureStyles(): void {
	if (document.getElementById(STYLE_ID)) return;
	const style = document.createElement("style");
	style.id = STYLE_ID;
	style.dataset.pagefindIgnore = "all";
	style.textContent = `
/* html body keeps these rules above the global
   body .article-search-navigation base rule in global.css. */
html body .article-search-navigation {
	position: fixed;
	z-index: 70;
	bottom: 20px;
	left: 50%;
	transform: translateX(-50%);
	flex-direction: row;
	justify-content: center;
	max-width: clamp(240px, 42vw, 520px);
	border: 1px solid rgba(195, 150, 245, 0.3);
	background: var(--band, #100f0e);
	color: var(--fg-body, rgba(244, 243, 241, 0.74));
	box-shadow:
		0 0 0 1px rgba(195, 150, 245, 0.1),
		0 18px 46px rgba(0, 0, 0, 0.62);
}
/* Narrow layouts: float clear of the music player and the floating TOC ball. */
@media (max-width: 1200px) {
	html body .article-search-navigation {
		bottom: 92px;
		max-width: min(440px, calc(100vw - 120px));
	}
}
@media (max-width: 900px) {
	html body .article-search-navigation {
		bottom: 150px;
		max-width: calc(100vw - 32px);
	}
}
html body .article-search-navigation[data-pagefind-ignore] {
	/* Keep the helper out of the Pagefind index even when it is open. */
	pointer-events: auto;
}
html body .article-search-query {
	max-width: 150px;
	overflow: hidden;
	color: var(--foreground, #f4f3f1);
	white-space: nowrap;
	text-overflow: ellipsis;
}
html body .article-search-navigation [role="status"] {
	color: var(--fg-label, rgba(244, 243, 241, 0.48));
	font-family: var(--font-mono);
}
html body .article-search-navigation button {
	color: var(--primary, #c396f5);
}
html body .article-search-navigation button:hover {
	border-color: var(--accent-line, rgba(195, 150, 245, 0.38));
	background: var(--accent-wash, rgba(195, 150, 245, 0.09));
}
html body .article-search-navigation button:focus-visible {
	outline: 2px solid var(--primary, #c396f5);
	outline-offset: 1px;
}
mark.article-search-match {
	padding: 0 1px;
	border-radius: 2px;
	background: rgba(195, 150, 245, 0.22);
	color: inherit;
}
mark.article-search-current {
	background: var(--primary, #c396f5);
	color: var(--primary-fg, #120c1a);
	outline: 2px solid var(--accent-line, rgba(195, 150, 245, 0.38));
}
[data-excerpt-card].is-search-target,
[data-resource-card].is-search-target,
[data-diary-card].is-search-target {
	border-color: var(--primary, #c396f5) !important;
	background: #141216 !important;
	box-shadow:
		0 0 0 1px var(--accent-line, rgba(195, 150, 245, 0.38)),
		0 14px 36px rgba(195, 150, 245, 0.12);
}
@media print {
	.article-search-navigation {
		display: none !important;
	}
	mark.article-search-match {
		background: transparent !important;
		color: inherit !important;
		outline: none !important;
	}
}
`;
	document.head.append(style);
}

function findHashElement(): HTMLElement | null {
	const raw = window.location.hash.replace(/^#/, "");
	if (!raw) return null;
	const direct = document.getElementById(raw);
	if (direct) return direct;
	try {
		const decoded = decodeURIComponent(raw);
		if (decoded !== raw) return document.getElementById(decoded);
	} catch {
		// ignore malformed percent encoding
	}
	return null;
}

/** Ensure a hash-targeted excerpt/resource card is not hidden by an active filter. */
function revealTargetCard(card: HTMLElement | null): void {
	if (!card || !card.hidden) return;
	if (card.matches("[data-excerpt-card]")) {
		const resetAllBtn = document.querySelector<HTMLButtonElement>(
			'[data-excerpts-root] [data-book-filter=""]',
		);
		resetAllBtn?.click();
		return;
	}
	if (card.matches("[data-resource-card]")) {
		const clearBtn = document.getElementById("resources-clear-btn") as HTMLButtonElement | null;
		if (clearBtn && !clearBtn.hidden) {
			clearBtn.click();
		} else {
			const allBtn = document.querySelector<HTMLButtonElement>(
				'#resources-root [data-category-filter="all"]',
			);
			allBtn?.click();
		}
	}
}

function clearHighlights(): void {
	window.clearTimeout(state.timer);
	state.timer = 0;
	state.panel?.remove();
	state.panel = undefined;
	state.targetCard?.classList.remove("is-search-target");
	state.targetCard = undefined;
	for (const staleTarget of document.querySelectorAll(".is-search-target")) {
		staleTarget.classList.remove("is-search-target");
	}
	// Defensive: remove any locator left over from a previous page / double init.
	for (const stale of document.querySelectorAll(".article-search-navigation")) stale.remove();
	for (const mark of state.marks) {
		const parent = mark.parentNode;
		mark.replaceWith(...mark.childNodes);
		parent?.normalize();
	}
	state.marks = [];
}

function initSearchHighlights(): void {
	ensureStyles();
	clearHighlights();

	const hashEl = findHashElement();
	const targetCard = hashEl?.matches(COLLECTION_CARD_SELECTOR) ? hashEl : null;
	if (targetCard) {
		revealTargetCard(targetCard);
		targetCard.classList.add("is-search-target");
		state.targetCard = targetCard;
	}

	const root =
		document.querySelector<HTMLElement>("#post-container #article-prose") ??
		document.querySelector<HTMLElement>("#article-prose") ??
		document.querySelector<HTMLElement>("#excerpts-list") ??
		document.querySelector<HTMLElement>("#resources-list") ??
		document.querySelector<HTMLElement>("#diary-list");

	const params = new URLSearchParams(window.location.search);
	const query = (params.get("highlight") || "").trim().slice(0, 300);
	const pattern = searchPattern(query, params.get("highlightCase") === "1");

	if (!root || !pattern) {
		if (targetCard) {
			state.timer = window.setTimeout(() => {
				if (targetCard.isConnected) {
					targetCard.scrollIntoView({ block: "center", behavior: "instant" });
				}
			}, 120);
		}
		return;
	}

	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
		acceptNode: (node) =>
			node.parentElement?.closest(
				"script,style,textarea,button:not(.res-card-tag),.katex,math,.anchor,.chapter-copy,[data-pagefind-ignore],mark",
			)
				? NodeFilter.FILTER_REJECT
				: NodeFilter.FILTER_ACCEPT,
	});
	const nodes: Text[] = [];
	while (walker.nextNode()) nodes.push(walker.currentNode as Text);

	for (const node of nodes) {
		const text = node.data;
		const fragment = document.createDocumentFragment();
		let offset = 0;
		for (const match of text.matchAll(pattern)) {
			const index = match.index ?? 0;
			fragment.append(document.createTextNode(text.slice(offset, index)));
			const mark = document.createElement("mark");
			mark.className = "article-search-match";
			mark.textContent = match[0];
			fragment.append(mark);
			state.marks.push(mark);
			offset = index + match[0].length;
		}
		if (offset > 0) {
			fragment.append(document.createTextNode(text.slice(offset)));
			node.replaceWith(fragment);
		}
	}

	const t = getClientI18n();
	const panel = document.createElement("div");
	panel.className = "article-search-navigation";
	panel.dataset.pagefindIgnore = "all";
	panel.setAttribute("role", "region");
	panel.setAttribute("aria-label", t.inArticleSearchAria);

	const label = document.createElement("span");
	label.className = "article-search-query";
	label.textContent = query;
	label.title = query;

	const status = document.createElement("span");
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	let current = -1;
	const selectIndex = (nextIndex: number, scroll = true) => {
		state.marks[current]?.classList.remove("article-search-current");
		if (state.marks.length > 0) {
			current = ((nextIndex % state.marks.length) + state.marks.length) % state.marks.length;
			const mark = state.marks[current];
			mark.classList.add("article-search-current");
			if (scroll) {
				const enclosingCard = mark.closest<HTMLElement>(COLLECTION_CARD_SELECTOR);
				if (enclosingCard) revealTargetCard(enclosingCard);
				for (
					let detail = mark.closest("details");
					detail;
					detail = detail.parentElement?.closest("details") || null
				) {
					detail.open = true;
				}
				mark.scrollIntoView({ block: "center", behavior: "instant" });
			}
		}
		status.textContent = state.marks.length
			? `${current + 1} / ${state.marks.length}`
			: t.inArticleNoMatch;
	};
	const move = (direction: number, scroll = true) => {
		selectIndex(current + direction, scroll);
	};

	panel.append(label, status);
	for (const [text, direction] of [
		[t.inArticlePrevMatch, -1],
		[t.inArticleNextMatch, 1],
	] as const) {
		const button = document.createElement("button");
		button.type = "button";
		button.textContent = text;
		button.disabled = state.marks.length === 0;
		button.addEventListener("click", () => move(direction));
		panel.append(button);
	}

	const close = document.createElement("button");
	close.type = "button";
	close.textContent = t.inArticleClose;
	close.setAttribute("aria-label", t.inArticleCloseAria);
	close.addEventListener("click", () => {
		clearHighlights();
		const next = new URL(window.location.href);
		next.searchParams.delete("highlight");
		next.searchParams.delete("highlightCase");
		window.history.replaceState(window.history.state, "", next);
		root.tabIndex = -1;
		root.focus({ preventScroll: true });
	});
	panel.append(close);

	state.panel = panel;
	document.body.append(panel);

	const initialIdx = targetCard
		? Math.max(0, state.marks.findIndex((mark) => targetCard.contains(mark)))
		: 0;
	selectIndex(initialIdx, false);

	// For collection cards (excerpts/resources/diary), the hash IS the search result anchor.
	// For articles, explicit chapter links keep priority over automatic search scrolling.
	if (targetCard) {
		state.timer = window.setTimeout(() => {
			if (!targetCard.isConnected) return;
			revealTargetCard(targetCard);
			const markInTarget = state.marks[current];
			if (markInTarget && targetCard.contains(markInTarget)) {
				markInTarget.scrollIntoView({ block: "center", behavior: "instant" });
			} else {
				targetCard.scrollIntoView({ block: "center", behavior: "instant" });
			}
		}, 150);
	} else if (!window.location.hash && state.marks.length > 0) {
		state.timer = window.setTimeout(() => {
			if (root.isConnected) move(0);
		}, 150);
	}
}

if (document.readyState === "loading") {
	document.addEventListener("DOMContentLoaded", initSearchHighlights, { once: true });
} else {
	initSearchHighlights();
}

// Re-run on every client-side navigation and drop the previous locator first.
document.addEventListener("astro:page-load", initSearchHighlights);
document.addEventListener("astro:before-swap", clearHighlights);
window.addEventListener("popstate", initSearchHighlights);
window.addEventListener("hashchange", initSearchHighlights);
