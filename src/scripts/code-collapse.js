/**
 * Collapsible code blocks — SPA-safe enhancement for Expressive Code frames.
 *
 * Adds a small chevron button to every title-less code frame. Clicking it folds
 * the block down to a preview (`.collapsed`) or expands it again (`.expanded`).
 *
 * The exported helpers are called from `src/scripts/fancybox-init.ts` on
 * `astro:page-load` and on `astro:before-swap`, so only one instance and one
 * MutationObserver ever exist per document.
 */

import { getClientI18n } from "../utils/client-i18n";

const PROCESSED = new WeakSet();
let observer = null;
let collapseListenerBound = false;
let debounceTimer = null;
let initialized = false;

const COLLAPSE_ICON = `
	<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
		<path fill="currentColor" d="m12 16.172l-4.95-4.95a1 1 0 1 0-1.414 1.414l5.657 5.657a1 1 0 0 0 1.414 0l5.657-5.657a1 1 0 0 0-1.414-1.414z"></path>
	</svg>
`;

function createToggleButton() {
	const t = getClientI18n();
	const button = document.createElement("button");
	button.type = "button";
	button.className = "collapse-toggle-btn";
	button.setAttribute("aria-label", t.codeCollapseToggle);
	button.setAttribute("title", t.codeCollapseToggle);
	button.setAttribute("aria-expanded", "true");
	button.setAttribute("data-pagefind-ignore", "all");
	button.innerHTML = COLLAPSE_ICON;
	return button;
}

function enhance(codeBlock) {
	if (PROCESSED.has(codeBlock)) return;

	const frame = codeBlock.querySelector(".frame");
	if (!frame) return;

	// Titled/terminal frames already have a header row; skip them so the fold
	// control never collides with tabs or the window chrome.
	if (frame.classList.contains("has-title") || frame.classList.contains("is-terminal")) {
		PROCESSED.add(codeBlock);
		return;
	}

	const hasFoldableContent = Boolean(frame.querySelector("pre code"));
	if (!hasFoldableContent) {
		PROCESSED.add(codeBlock);
		return;
	}

	codeBlock.classList.add("collapsible");
	if (!codeBlock.classList.contains("collapsed")) {
		codeBlock.classList.add("expanded");
	}

	// Cached SPA pages can restore a cloned button without its listener; the
	// delegated handler below re-uses whatever is in the DOM, so stale buttons
	// only need their visual state reset.
	frame.querySelectorAll(".collapse-toggle-btn").forEach((button) => button.remove());

	const toggle = createToggleButton();
	toggle.setAttribute("aria-expanded", codeBlock.classList.contains("expanded") ? "true" : "false");
	frame.appendChild(toggle);

	PROCESSED.add(codeBlock);
}

function setupCodeBlocks() {
	requestAnimationFrame(() => {
		if (!document.body) return;
		document.querySelectorAll(".expressive-code").forEach(enhance);
	});
}

function toggleCollapse(codeBlock) {
	const isCollapsed = codeBlock.classList.contains("collapsed");
	codeBlock.classList.toggle("collapsed", !isCollapsed);
	codeBlock.classList.toggle("expanded", isCollapsed);

	const toggle = codeBlock.querySelector(".collapse-toggle-btn");
	toggle?.setAttribute("aria-expanded", isCollapsed ? "true" : "false");

	document.dispatchEvent(
		new CustomEvent("codeBlockToggle", {
			detail: { collapsed: !isCollapsed, element: codeBlock },
		}),
	);
}

function onDocumentClick(event) {
	const target = event.target;
	if (!(target instanceof Element)) return;
	const button = target.closest(".collapse-toggle-btn");
	if (!button) return;

	const codeBlock = button.closest(".expressive-code");
	if (!codeBlock) return;

	event.preventDefault();
	event.stopPropagation();
	toggleCollapse(codeBlock);

	// Release pointer focus so moving the cursor away lets :focus-within clear
	// and the top-right language badge reappear, while keeping keyboard focus
	// intact for Enter/Space toggling.
	if (event.detail > 0 && button instanceof HTMLElement) {
		button.blur();
	}
}

function bindCollapseDelegation() {
	if (collapseListenerBound) return;
	collapseListenerBound = true;
	document.addEventListener("click", onDocumentClick);
	document.addEventListener("keydown", (event) => {
		if (event.key !== "Enter" && event.key !== " ") return;
		const target = event.target;
		if (!(target instanceof Element)) return;
		const button = target.closest(".collapse-toggle-btn");
		if (!button) return;
		const codeBlock = button.closest(".expressive-code");
		if (!codeBlock) return;
		event.preventDefault();
		toggleCollapse(codeBlock);
	});
}

function startObserver() {
	if (!document.body) return;
	observer?.disconnect();

	observer = new MutationObserver((mutations) => {
		let shouldReinit = false;
		for (const mutation of mutations) {
			for (const node of mutation.addedNodes) {
				if (node.nodeType !== Node.ELEMENT_NODE) continue;
				if (
					node.classList.contains("expressive-code") ||
					node.querySelector?.(".expressive-code")
				) {
					shouldReinit = true;
					break;
				}
			}
			if (shouldReinit) break;
		}

		if (!shouldReinit) return;
		clearTimeout(debounceTimer);
		debounceTimer = setTimeout(setupCodeBlocks, 40);
	});

	observer.observe(document.body, { childList: true, subtree: true });
}

/** Initialise folding for the current document. Idempotent. */
export function initCodeCollapse() {
	bindCollapseDelegation();
	setupCodeBlocks();
	if (!initialized) {
		initialized = true;
		startObserver();
	}
}

/** Tear down observers/timers before an SPA page swap. */
export function destroyCodeCollapse() {
	clearTimeout(debounceTimer);
	debounceTimer = null;
	observer?.disconnect();
	observer = null;
	initialized = false;
}

/** Collapse every foldable block on the page. */
export function collapseAllCodeBlocks() {
	document.querySelectorAll(".expressive-code.expanded").forEach((block) => {
		toggleCollapse(block);
	});
}

/** Expand every folded block on the page. */
export function expandAllCodeBlocks() {
	document.querySelectorAll(".expressive-code.collapsed").forEach((block) => {
		toggleCollapse(block);
	});
}

/*
 * Self-register Astro view-transition hooks as well: even when this module is
 * loaded on its own (without fancybox-init.ts), folding still follows SPA
 * navigations and tears its observer down before the DOM is swapped.
 */
if (typeof document !== "undefined") {
	document.addEventListener("astro:page-load", () => initCodeCollapse());
	document.addEventListener("astro:before-swap", () => destroyCodeCollapse());
}
