/**
 * Language badge for Expressive Code blocks.
 *
 * Shows the detected language in the top-right corner of every title-less code
 * frame (falling back to `code` when no language was specified after ``` — in
 * which case Shiki also leaves the code unhighlighted). Quietly fades away on
 * hover so the custom copy/collapse buttons can take its place.
 */
import { definePlugin } from "@expressive-code/core";

interface AstNode {
	type?: string;
	tagName?: string;
	properties?: Record<string, unknown>;
	children?: AstNode[];
}

function normalizeLanguageLabel(raw: string | undefined): string {
	const cleaned = (raw ?? "").trim();
	if (!cleaned || /^(txt|text|plaintext|plain|none)$/i.test(cleaned)) {
		return "code";
	}
	return cleaned;
}

function attachLanguageToFrame(node: AstNode | undefined, label: string): void {
	if (!node) return;
	if (!node.properties) node.properties = {};
	const classList = Array.isArray(node.properties.className)
		? node.properties.className.map(String)
		: typeof node.properties.className === "string"
			? node.properties.className.split(/\s+/)
			: [];
	if (classList.includes("frame")) {
		node.properties["data-language"] = label;
	}
	if (Array.isArray(node.children)) {
		for (const child of node.children) {
			attachLanguageToFrame(child, label);
		}
	}
}

export function pluginLanguageBadge() {
	return definePlugin({
		name: "Language Badge",
		hooks: {
			postprocessRenderedBlock: ({ codeBlock, renderData }) => {
				const label = normalizeLanguageLabel(codeBlock.language);
				const root = renderData.blockAst as unknown as AstNode;
				if (root.properties) {
					root.properties["data-language"] = label;
				}
				attachLanguageToFrame(root, label);
			},
		},
		baseStyles: () => `
			.frame[data-language]:not(.has-title):not(.is-terminal) {
				position: relative;
			}

			.frame[data-language]:not(.has-title):not(.is-terminal)::after {
				position: absolute;
				z-index: 6;
				right: 0.65em;
				top: 0.6em;
				left: auto;
				bottom: auto;
				width: auto;
				height: auto;
				padding: 0.14em 0.6em;
				content: attr(data-language);
				font-family: var(--ec-codeFontFml);
				font-size: 0.72em;
				font-weight: 600;
				letter-spacing: 0.04em;
				line-height: 1.5;
				color: #c9a4f7;
				background: rgba(195, 150, 245, 0.12);
				border: 1px solid rgba(195, 150, 245, 0.24);
				border-radius: 999px;
				pointer-events: none;
				opacity: 1;
				transform: translateY(0);
				transition: opacity 0.18s ease, transform 0.18s ease;
			}

			@media (hover: hover) {
				.frame[data-language]:not(.has-title):not(.is-terminal):hover::after,
				.frame[data-language]:not(.has-title):not(.is-terminal):focus-within::after {
					opacity: 0;
					transform: translateY(-2px);
				}
			}

			@media (hover: none), (max-width: 640px) {
				.frame[data-language]:not(.has-title):not(.is-terminal)::after {
					display: none;
				}
			}
		`,
	});
}
