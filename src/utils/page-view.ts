const initializedScripts = new Set<string>();

/** Ensure a client-side module initializes only once across View Transitions. */
export function runOnce(key: string, initialize: () => void): void {
	if (initializedScripts.has(key)) return;
	initializedScripts.add(key);
	try {
		initialize();
	} catch (error) {
		initializedScripts.delete(key);
		throw error;
	}
}

/** Subscribe to Astro ClientRouter page loads and browser history navigation. */
export function onPageView(callback: () => void): () => void {
	document.addEventListener("astro:page-load", callback);
	window.addEventListener("popstate", callback);
	return () => {
		document.removeEventListener("astro:page-load", callback);
		window.removeEventListener("popstate", callback);
	};
}
