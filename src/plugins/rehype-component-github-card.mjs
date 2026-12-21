/// <reference types="mdast" />
import { h } from "hastscript";

/**
 * Creates a GitHub Card component.
 *
 * @param {Object} properties - The properties of the component.
 * @param {string} properties.repo - The GitHub repository in the format "owner/repo".
 * @param {import('mdast').RootContent[]} children - The children elements of the component.
 * @returns {import('mdast').Parent} The created GitHub Card component.
 */
export function GithubCardComponent(properties, children) {
	if (Array.isArray(children) && children.length !== 0)
		return h("div", { class: "hidden" }, [
			'Invalid directive. ("github" directive must be leaf type "::github{repo="owner/repo"}")',
		]);

	if (typeof properties.repo !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(properties.repo))
		return h(
			"div",
			{ class: "hidden" },
			'Invalid repository. ("repo" attributte must be in the format "owner/repo")',
		);

	const repo = properties.repo;
	const repoJs = JSON.stringify(repo);
	const cardUuid = `GC${Math.random().toString(36).slice(-6)}`; // Collisions are not important
	const cardUuidJs = JSON.stringify(cardUuid);

	const nAvatar = h(`div#${cardUuid}-avatar`, { class: "gc-avatar" });
	const nLanguage = h(
		`span#${cardUuid}-language`,
		{ class: "gc-language" },
		"Waiting...",
	);

	const nTitle = h("div", { class: "gc-titlebar" }, [
		h("div", { class: "gc-titlebar-left" }, [
			h("div", { class: "gc-owner" }, [
				nAvatar,
				h("div", { class: "gc-user" }, repo.split("/")[0]),
			]),
			h("div", { class: "gc-divider" }, "/"),
			h("div", { class: "gc-repo" }, repo.split("/")[1]),
		]),
		h("div", { class: "github-logo" }),
	]);

	const nDescription = h(
		`div#${cardUuid}-description`,
		{ class: "gc-description" },
		"Waiting for api.github.com...",
	);

	const nStars = h(`div#${cardUuid}-stars`, { class: "gc-stars" }, "00K");
	const nForks = h(`div#${cardUuid}-forks`, { class: "gc-forks" }, "0K");
	const nLicense = h(
		`div#${cardUuid}-license`,
		{ class: "gc-license" },
		"0K",
	);

	const nScript = h(
		`script#${cardUuid}-script`,
		{ type: "text/javascript", defer: true },
		`
      (() => {
      const cardId = ${cardUuidJs};
      const repoName = ${repoJs};
      fetch("https://api.github.com/repos/" + encodeURIComponent(repoName.split("/")[0]) + "/" + encodeURIComponent(repoName.split("/")[1]), { referrerPolicy: "no-referrer", headers: { Accept: "application/vnd.github+json" } }).then(response => {
        if (!response.ok) throw new Error("GitHub API responded with " + response.status);
        return response.json();
      }).then(data => {
        const byId = suffix => document.getElementById(cardId + "-" + suffix);
        const card = byId("card");
        const compact = value => Intl.NumberFormat("en-us", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value) || 0).replaceAll("\\u202f", "");
        byId("description").innerText = data.description?.replace(/:[a-zA-Z0-9_]+:/g, "") || "Description not set";
        byId("language").innerText = data.language || "Plain text";
        byId("forks").innerText = compact(data.forks);
        byId("stars").innerText = compact(data.stargazers_count);
        const avatarEl = byId("avatar");
        avatarEl.style.backgroundImage = "url(" + (data.owner?.avatar_url || "") + ")";
        avatarEl.style.backgroundColor = "transparent";
        byId("license").innerText = data.license?.spdx_id || "no-license";
        card?.classList.remove("fetch-waiting");
      }).catch(err => {
        const byId = suffix => document.getElementById(cardId + "-" + suffix);
        const card = byId("card");
        card?.classList.remove("fetch-waiting");
        card?.classList.add("fetch-error");
        const description = byId("description");
        if (description) description.innerText = "无法加载 GitHub 仓库信息，请点击前往仓库主页。";
        for (const suffix of ["stars", "forks", "license", "language"]) {
          const element = byId(suffix);
          if (element) element.innerText = "";
        }
      })
      })();
    `,
	);

	return h(
		`a#${cardUuid}-card`,
		{
			class: "card-github fetch-waiting no-styling",
			href: `https://github.com/${repo}`,
			target: "_blank",
			repo,
		},
		[
			nTitle,
			nDescription,
			h("div", { class: "gc-infobar" }, [
				nStars,
				nForks,
				nLicense,
				nLanguage,
			]),
			nScript,
		],
	);
}
