import MarkdownIt from "markdown-it";

// Keep the Markdown parser out of the browser's shared search/highlight bundle.
const markdown = new MarkdownIt({ html: true });

function readableText(text: string): string {
	return text
		.replace(/^::(?:github|baidu)\{([^\r\n]*)\}$/gm, (_, attributes: string) =>
			Array.from(attributes.matchAll(/\b(?:title|description|repo)="([^"]*)"/g), match => match[1]).join(" "),
		)
		// Drop math delimiters and formatting commands, never their arguments.
		.replace(/\$/g, "")
		.replace(/\\(?:[dt]?frac|text|mathrm|mathbf|mathbb|operatorname)(?=\s*\{)/g, "");
}

/** Extract searchable prose and literal code without treating comparisons as tags. */
export function cleanSearchText(body: string): string {
	const parts: string[] = [];
	for (const block of markdown.parse(body, {})) {
		if (block.type === "fence" || block.type === "code_block") {
			parts.push(block.content);
		} else if (block.type === "html_block") {
			// Markdown passes raw HTML blocks through, including their visible text.
			parts.push(block.content.replace(/<!--[\s\S]*?-->/g, " ")
				.replace(/<\/?[a-z][a-z0-9-]*(?:[ \t]+[^<>\r\n]*)?\/?>/gi, " "));
		} else if (block.type === "inline") {
			// Join inline formatting without inserting gaps inside a word.
			let line = "";
			for (const token of block.children ?? []) {
				switch (token.type) {
					case "text":
						line += readableText(token.content);
						break;
					case "code_inline":
						line += token.content;
						break;
					case "softbreak":
					case "hardbreak":
						line += " ";
						break;
					case "html_inline":
						if (/^<br\b/i.test(token.content)) line += " ";
						break;
				}
			}
			parts.push(line);
		}
	}
	return parts.join(" ").replace(/\u200b/g, "").replace(/\s+/g, " ").trim();
}
