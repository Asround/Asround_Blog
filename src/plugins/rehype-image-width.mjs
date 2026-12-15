import { visit } from "unist-util-visit";

export function rehypeImageWidth() {
	const regex = / w-([0-9]+)(%|px)/;

	return (tree) => {
		visit(tree, "element", (node, index, parent) => {
			if (
				node.tagName === "img" &&
				node.properties &&
				node.properties.alt
			) {
				const alt = node.properties.alt;
				const match = alt.match(regex);

				if (match) {
					const width = match[1];
					const unit = match[2];
					node.properties.alt = alt.replace(regex, "").trim();
					if (unit === "px") {
						node.properties.style = `width: ${width}px; max-width: 100%; height: auto;`;
					} else {
						node.properties.style = `width: ${width}%; max-width: 100%; height: auto; display: block; margin: 0 auto;`;
					}

					const figureChildren = [node];

					if (node.properties.title) {
						const figcaption = {
							type: "element",
							tagName: "figcaption",
							properties: { className: ["img-caption"] },
							children: [
								{
									type: "text",
									value: node.properties.title,
								},
							],
						};
						figureChildren.push(figcaption);
					}

					const figure = {
						type: "element",
						tagName: "figure",
						properties: { className: ["img-figure"] },
						children: figureChildren,
					};

					if (parent && index !== undefined) {
						parent.children[index] = figure;
					}
				}
			}
		});
	};
}

