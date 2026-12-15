import { h } from "hastscript";
import { visit } from "unist-util-visit";

/**
 * Wrap remark-generated `mermaid-container` nodes in the runtime markup that
 * `src/scripts/mermaid-init.ts` expects.
 *
 * Rendering is intentionally left to the client script: it loads Mermaid from
 * a CDN only on pages that actually contain a diagram, which keeps every other
 * page's first paint free of the ~1 MB library.
 */
export function rehypeMermaid() {
	return (tree) => {
		visit(tree, "element", (node) => {
			if (
				node.tagName !== "div" ||
				!node.properties ||
				!Array.isArray(node.properties.className) ||
				!node.properties.className.includes("mermaid-container")
			) {
				return;
			}

			const mermaidCode = node.properties["data-mermaid-code"] || "";

			node.properties = { className: ["mermaid-diagram-container"] };
			node.children = [
				h(
					"div",
					{
						class: "mermaid",
						"data-mermaid-code": mermaidCode,
					},
					mermaidCode,
				),
			];
		});
	};
}
