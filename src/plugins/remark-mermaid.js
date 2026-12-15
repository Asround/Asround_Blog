import { visit } from "unist-util-visit";

/**
 * Turn ```mermaid fenced code blocks into a custom `mermaid` mdast node.
 *
 * This runs in the remark phase, before Expressive Code sees the tree, so the
 * diagram source is never rendered as a regular (copyable) code block.
 */
export function remarkMermaid() {
	return (tree) => {
		visit(tree, "code", (node) => {
			if (node.lang !== "mermaid") return;

			node.type = "mermaid";
			node.data = {
				hName: "div",
				hProperties: {
					className: ["mermaid-container"],
					"data-mermaid-code": node.value,
				},
			};
		});
	};
}
