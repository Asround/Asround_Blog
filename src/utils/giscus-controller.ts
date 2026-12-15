import type { GiscusWidget } from "giscus";
import bundledStylesheet from "../../public/giscus.css?raw";

/**
 * The blog's dark Obsidian giscus theme is bundled with the site. Keeping it as
 * an inline data URL means the iframe never waits on a CDN request, never picks
 * up a stale cached stylesheet, and never needs localhost network permission.
 */
const bundledTheme = `data:text/css;charset=utf-8,${encodeURIComponent(bundledStylesheet)}`;

export type CommentState =
	| "waiting"
	| "loading"
	| "ready"
	| "slow"
	| "warning"
	| "limited"
	| "configuration"
	| "error"
	| "reload";

export interface GiscusConfig {
	repo: string;
	repoId: string;
	category: string;
	categoryId: string;
	lang?: string;
	/** Optional external theme stylesheet. Defaults to the bundled dark theme. */
	themeStylesheet?: string;
}

const CONFIG_ERROR_RE =
	/repository not found|could not resolve to a repository|category not found|(?:unable|could not) to? find (?:repo|repository|category)|not installed|invalid (?:repo|category)|not enabled|missing required param|origin not allowed/i;

const RATE_LIMIT_RE = /rate.?limit|too many requests|\b429\b/i;
const SESSION_ERROR_RE = /Bad credentials|Invalid state|expired/i;

function hasValidConfig(config: GiscusConfig): boolean {
	return (
		/^[^/\s]+\/[^/\s]+$/.test(config.repo.trim()) &&
		Boolean(config.repoId.trim()) &&
		Boolean(config.category.trim()) &&
		Boolean(config.categoryId.trim())
	);
}

function hasStoredGiscusSession(): boolean {
	try {
		return localStorage.getItem("giscus-session") !== null;
	} catch {
		return false;
	}
}

/**
 * Mount one article's giscus widget.
 *
 * Every mounted article owns its widget, observers and timers. Nothing is
 * stored globally, so the caller can destroy and re-create it safely on
 * `astro:before-swap` / `astro:page-load`. The host stays hidden until giscus
 * emits discussion metadata (or "Discussion not found"), so 307/CSP error
 * frames and timeouts never expose a light-gray browser error box.
 */
export function mountGiscus(
	host: HTMLElement,
	config: GiscusConfig,
	term: string,
	onState: (state: CommentState, dataReady: boolean) => void,
	stylesheetUrl: string = config.themeStylesheet || bundledTheme,
) {
	let disposed = false;
	let generation = 0;
	let widget: GiscusWidget | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let intersection: IntersectionObserver | undefined;
	let assetRequest: AbortController | undefined;
	let dataReady = false;
	let inlineTheme: string | undefined;
	let themeResent = false;
	let themedFrame: HTMLIFrameElement | undefined;

	const emit = (state: CommentState) => {
		onState(state, dataReady);
	};

	const syncColorScheme = () => {
		// Site is fixed dark (no light theme); keep the embedded frame dark too.
		if (widget?.iframeRef) widget.iframeRef.style.colorScheme = "dark";
	};

	const onFrameLoad = () => {
		themeResent = false;
		if (disposed || !widget?.iframeRef || widget.iframeRef !== themedFrame) return;
		// A navigation starts a new giscus handshake. Keep the existing iframe in
		// place so an unsent editor draft survives, but don't treat stale readiness
		// as proof that the reloaded session has recovered.
		if (dataReady) {
			dataReady = false;
			clearTimeout(timer);
			timer = setTimeout(() => {
				if (!disposed && widget?.iframeRef === themedFrame && !dataReady) emit("slow");
			}, 6000);
			emit("loading");
		}
		syncColorScheme();
	};

	const clearWidget = () => {
		clearTimeout(timer);
		timer = undefined;
		assetRequest?.abort();
		assetRequest = undefined;
		themedFrame?.removeEventListener("load", onFrameLoad);
		themedFrame = undefined;
		widget?.remove();
		widget = undefined;
		dataReady = false;
		inlineTheme = undefined;
		themeResent = false;
	};

	const fail = (state: "error" | "reload" | "configuration" | "limited" = "error") => {
		clearWidget();
		emit(state);
	};

	const ready = () => {
		// Metadata proves the child app is running. Re-send our theme in case its
		// initial load/config message raced the child's message-listener setup.
		if (inlineTheme && !themeResent && widget?.iframeRef?.contentWindow) {
			themeResent = true;
			widget.iframeRef.contentWindow.postMessage(
				{ giscus: { setConfig: { theme: inlineTheme } } },
				"https://giscus.app",
			);
		}
		dataReady = true;
		clearTimeout(timer);
		timer = undefined;
		emit("ready");
	};

	const onCspViolation = (event: SecurityPolicyViolationEvent) => {
		if (disposed || dataReady || !widget) return;
		const directive = event.effectiveDirective || event.violatedDirective || "";
		if (!/^(?:frame-src|child-src|default-src)\b/i.test(directive)) return;
		const blocked = String(event.blockedURI || "").toLowerCase();
		if (blocked.includes("giscus.app") || blocked.includes("github.com")) {
			++generation;
			fail("error");
		}
	};

	const receive = (event: MessageEvent) => {
		if (
			event.origin !== "https://giscus.app" ||
			!widget?.iframeRef ||
			event.source !== widget.iframeRef.contentWindow
		) {
			return;
		}
		const message = event.data?.giscus;
		if (!message || typeof message !== "object") return;

		const error = String(message.error || "");
		// Empty discussions are a completed load, not a configuration failure.
		if (error.includes("Discussion not found")) {
			ready();
		} else if (SESSION_ERROR_RE.test(error)) {
			// The official component clears an expired stored session and reloads itself.
			// When no session is stored and metadata never arrived, fail cleanly.
			if (!dataReady && !hasStoredGiscusSession()) {
				++generation;
				fail("error");
			}
		} else if (error) {
			clearTimeout(timer);
			timer = undefined;
			if (!dataReady) {
				++generation;
				if (RATE_LIMIT_RE.test(error)) {
					fail("limited");
				} else if (CONFIG_ERROR_RE.test(error)) {
					fail("configuration");
				} else {
					fail("error");
				}
			} else if (RATE_LIMIT_RE.test(error)) {
				// Retain the visible widget and any existing editor after dataReady.
				emit("limited");
			} else {
				// A transient error after dataReady must not destroy an unsent draft.
				emit("warning");
			}
		} else if (
			message.discussion &&
			typeof message.discussion.id === "string" &&
			message.discussion.id.trim()
		) {
			ready();
		}
		// resizeHeight is layout information only: it neither proves that data has
		// arrived nor clears a warning. The official component handles iframe sizing.
	};

	document.addEventListener("securitypolicyviolation", onCspViolation);
	window.addEventListener("message", receive);

	async function resolveTheme(): Promise<string> {
		if (!stylesheetUrl) return "dark";
		// Inline theme: no timeout, extra iframe fetch, stale CDN response or
		// localhost network permission.
		if (stylesheetUrl.startsWith("data:text/css")) return stylesheetUrl;

		const request = new AbortController();
		assetRequest = request;
		const timeout = setTimeout(() => request.abort(), 2000);
		try {
			// Other explicitly configured URLs retain their CSS base path. A failed
			// preflight uses the bundled blog theme, never a light fallback.
			const response = await fetch(stylesheetUrl, { mode: "cors", signal: request.signal });
			const valid = response.ok && response.headers.get("content-type")?.includes("text/css");
			await response.body?.cancel();
			return valid ? stylesheetUrl : bundledTheme;
		} catch {
			return bundledTheme;
		} finally {
			clearTimeout(timeout);
			if (assetRequest === request) assetRequest = undefined;
		}
	}

	async function load() {
		if (disposed) return;
		intersection?.disconnect();
		const attempt = ++generation;
		clearWidget();

		if (!hasValidConfig(config)) {
			fail("configuration");
			return;
		}

		emit("loading");

		timer = setTimeout(() => {
			if (disposed || attempt !== generation || dataReady) return;
			if (widget?.iframeRef) {
				// Keep the host hidden until metadata arrives; late metadata can still
				// recover, while 307/CSP-blocked frames never become visible.
				emit("slow");
			} else {
				++generation;
				fail("error");
			}
		}, 6000);

		try {
			const { GiscusWidget } = await import("giscus");
			if (disposed || attempt !== generation) return;

			const widgetTheme = await resolveTheme();
			if (disposed || attempt !== generation) return;

			const usesInlineTheme = widgetTheme.startsWith("data:text/css;");
			inlineTheme = usesInlineTheme ? widgetTheme : undefined;

			const returningFromLogin = new URL(location.href).searchParams.has("giscus");
			const savedState = history.state;

			// Construct directly so storage/privacy exceptions are caught here;
			// createElement reports custom-element constructor failures globally.
			const element = new GiscusWidget();
			// The official component consumes OAuth callbacks. Preserve Astro
			// ClientRouter's history state across that replaceState call.
			if (returningFromLogin && savedState && history.state == null) {
				history.replaceState(
					{ ...savedState, url: location.pathname + location.search + location.hash },
					"",
					location.href,
				);
			}

			widget = element;
			Object.assign(element, {
				id: "comments",
				repo: config.repo,
				repoId: config.repoId,
				category: config.category,
				categoryId: config.categoryId,
				mapping: "specific",
				term,
				strict: "1",
				reactionsEnabled: "0",
				emitMetadata: "1",
				inputPosition: "top",
				lang: config.lang || "zh-CN",
				// Keep the iframe URL short; always start dark, then send bundled CSS
				// via the official config message after initial render.
				theme: usesInlineTheme ? "dark" : widgetTheme,
				loading: "eager",
			});
			host.append(element);
			await element.updateComplete;
			if (disposed || attempt !== generation) return;

			themedFrame = element.iframeRef;
			themedFrame?.addEventListener("load", onFrameLoad);
			syncColorScheme();
			if (usesInlineTheme) element.theme = widgetTheme;
			if (returningFromLogin) host.closest("section")?.scrollIntoView({ block: "start" });
		} catch {
			if (!disposed && attempt === generation) fail("error");
		}
	}

	const observeTarget = host.closest("section") ?? host.parentElement ?? host;
	if (new URL(location.href).searchParams.has("giscus") || !("IntersectionObserver" in window)) {
		void load();
	} else {
		intersection = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) void load();
			},
			{ rootMargin: "400px 0px" },
		);
		intersection.observe(observeTarget);
	}

	return {
		retry: () => {
			void load();
		},
		destroy: () => {
			disposed = true;
			++generation;
			intersection?.disconnect();
			intersection = undefined;
			document.removeEventListener("securitypolicyviolation", onCspViolation);
			window.removeEventListener("message", receive);
			clearWidget();
		},
	};
}
