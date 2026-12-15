/**
 * On-demand Mermaid renderer.
 *
 * - No diagram on the page → nothing is fetched at all.
 * - First diagram → Mermaid 11 is loaded from a CDN (with fallbacks).
 * - Rendered with the dark theme plus violet Asround theme variables.
 * - Rendering failures degrade to a readable source block instead of a blank box.
 * - Works with Astro view transitions (`astro:page-load` / `astro:before-swap`).
 */

import { getClientI18n } from "../utils/client-i18n";

type MermaidApi = {
	initialize: (config: Record<string, unknown>) => void;
	render: (id: string, code: string) => Promise<{ svg: string }>;
};

type MermaidWindow = Window & { mermaid?: MermaidApi };

const CDN_SOURCES = [
	"https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js",
	"https://unpkg.com/mermaid@11/dist/mermaid.min.js",
];

const MERMAID_CONFIG = {
	startOnLoad: false,
	theme: "dark",
	darkMode: true,
	securityLevel: "loose",
	errorLevel: "warn",
	logLevel: "error",
	fontFamily: "inherit",
	flowchart: { useMaxWidth: true, htmlLabels: true, curve: "basis" },
	sequence: { useMaxWidth: true, mirrorActors: false },
	themeVariables: {
		darkMode: true,
		background: "#17171f",
		primaryColor: "#241a33",
		primaryTextColor: "#f4f3f1",
		primaryBorderColor: "#c396f5",
		secondaryColor: "#1d1a24",
		secondaryTextColor: "#e9e6ef",
		secondaryBorderColor: "#6e5a8a",
		tertiaryColor: "#121218",
		tertiaryTextColor: "#cfc9d6",
		tertiaryBorderColor: "#3a3346",
		lineColor: "#a58bc9",
		textColor: "#d9d4e2",
		mainBkg: "#241a33",
		nodeBorder: "#c396f5",
		nodeTextColor: "#f4f3f1",
		clusterBkg: "#121218",
		clusterBorder: "#3a2f4a",
		edgeLabelBackground: "#17171f",
		labelBackground: "#17171f",
		actorBkg: "#241a33",
		actorBorder: "#c396f5",
		actorTextColor: "#f4f3f1",
		actorLineColor: "#6e5a8a",
		signalColor: "#a58bc9",
		signalTextColor: "#d9d4e2",
		noteBkgColor: "#1d1a24",
		noteBorderColor: "#6e5a8a",
		noteTextColor: "#e9e6ef",
		activationBkgColor: "#241a33",
		activationBorderColor: "#c396f5",
		fontFamily: "inherit",
		fontSize: "16px",
	},
};

let loadingPromise: Promise<MermaidApi> | null = null;
let renderEpoch = 0;
const inFlight = new WeakSet<HTMLElement>();

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

function loadScript(src: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const script = document.createElement("script");
		script.src = src;
		script.async = true;
		script.crossOrigin = "anonymous";
		script.addEventListener("load", () => resolve(), { once: true });
		script.addEventListener(
			"error",
			() => {
				script.remove();
				reject(new Error(`Failed to load Mermaid from ${src}`));
			},
			{ once: true },
		);
		document.head.appendChild(script);
	});
}

async function loadMermaid(): Promise<MermaidApi> {
	const existing = (window as MermaidWindow).mermaid;
	if (existing && typeof existing.render === "function") return existing;

	if (!loadingPromise) {
		loadingPromise = (async () => {
			// Try every CDN in order; the first working one wins.
			let lastError: unknown = null;
			for (const source of CDN_SOURCES) {
				try {
					await loadScript(source);
					const api = (window as MermaidWindow).mermaid;
					if (api && typeof api.render === "function") return api;
				} catch (error) {
					lastError = error;
				}
			}
			throw lastError instanceof Error
				? lastError
				: new Error("Mermaid is unavailable");
		})().finally(() => {
			// Allow a later retry after a transient network failure.
			if (!(window as MermaidWindow).mermaid) loadingPromise = null;
		});
	}

	return loadingPromise;
}

function showSourceFallback(element: HTMLElement, code: string, message: string) {
	element.dataset.mermaidRendered = "source";
	element.innerHTML = `
		<div class="mermaid-error" role="note">
			<p>${escapeHtml(message)}</p>
			<pre class="mermaid-source"><code>${escapeHtml(code)}</code></pre>
		</div>
	`;
}

async function renderDiagram(
	element: HTMLElement,
	api: MermaidApi,
	index: number,
	epoch: number,
): Promise<void> {
	if (inFlight.has(element) || element.dataset.mermaidRendered === "true") return;

	const code = element.getAttribute("data-mermaid-code") ?? element.textContent ?? "";
	if (!code.trim()) return;

	inFlight.add(element);
	try {
		const t = getClientI18n();
		element.innerHTML = `<div class="mermaid-loading">${escapeHtml(t.mermaidRendering)}</div>`;
		api.initialize(MERMAID_CONFIG);

		const id = `mermaid-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 6)}`;
		const { svg } = await api.render(id, code);
		if (epoch !== renderEpoch) return;

		const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
		const svgElement = parsed.documentElement;
		if (!svgElement || svgElement.tagName.toLowerCase() !== "svg") {
			throw new Error("Mermaid returned an invalid SVG");
		}

		svgElement.setAttribute("width", "100%");
		svgElement.removeAttribute("height");
		svgElement.style.maxWidth = "100%";
		svgElement.style.height = "auto";
		svgElement.setAttribute("role", "img");

		element.innerHTML = "";
		element.appendChild(svgElement);
		element.dataset.mermaidRendered = "true";
	} catch (error) {
		if (epoch !== renderEpoch) return;
		console.warn("[mermaid] failed to render diagram", error);
		showSourceFallback(element, code, getClientI18n().mermaidRenderFailed);
	} finally {
		inFlight.delete(element);
	}
}

/** Render every `.mermaid` placeholder in the current document. */
export async function initMermaid(): Promise<void> {
	const elements = Array.from(
		document.querySelectorAll<HTMLElement>(".mermaid[data-mermaid-code]"),
	);
	if (elements.length === 0) return;

	const epoch = ++renderEpoch;
	let api: MermaidApi;
	try {
		api = await loadMermaid();
	} catch (error) {
		console.error("[mermaid] library could not be loaded", error);
		elements.forEach((element) =>
			showSourceFallback(
				element,
				element.getAttribute("data-mermaid-code") ?? element.textContent ?? "",
				getClientI18n().mermaidLoadFailed,
			),
		);
		return;
	}

	// Render sequentially: Mermaid keeps shared parser state and parallel
	// `render()` calls can interleave diagram definitions.
	for (let index = 0; index < elements.length; index++) {
		if (epoch !== renderEpoch) return;
		await renderDiagram(elements[index], api, index, epoch);
	}
}

/** Cancel pending work before an SPA swap. */
export function destroyMermaid(): void {
	renderEpoch += 1;
}

let listenersBound = false;

function bindPageListeners(): void {
	if (listenersBound) return;
	listenersBound = true;

	document.addEventListener("astro:page-load", () => {
		void initMermaid();
	});

	document.addEventListener("astro:before-swap", () => {
		destroyMermaid();
	});

	// Fallback for the very first load when no Astro router is present:
	// `astro:page-load` may never fire on a plain static navigation.
	const boot = () => {
		if (document.querySelector(".mermaid[data-mermaid-code]")) void initMermaid();
	};
	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", boot, { once: true });
	} else {
		boot();
	}
}

bindPageListeners();
