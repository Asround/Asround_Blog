import { categoryLabelKeys, site } from "../config";
import I18nKey from "./i18nKey";
import { en } from "./languages/en";
import { ja } from "./languages/ja";
import { zh_CN } from "./languages/zh_CN";
import { zh_TW } from "./languages/zh_TW";

export type Translation = {
	[K in I18nKey]: string;
};

const defaultTranslation = en;

const map: { [key: string]: Translation } = {
	en: en,
	en_us: en,
	en_gb: en,
	en_au: en,
	zh_cn: zh_CN,
	zh_tw: zh_TW,
	ja: ja,
	ja_jp: ja,
};

export function getTranslation(lang: string): Translation {
	const key = lang.trim().toLowerCase().replace(/-/g, "_");
	const language = key.split("_")[0];
	return map[key] || map[language] || defaultTranslation;
}

export function i18n(key: I18nKey): string {
	const lang = site.lang || "en";
	return getTranslation(lang)[key];
}

export function i18nFormat(key: I18nKey, vars?: Record<string, string | number>): string {
	let text = i18n(key);
	if (!vars) return text;
	for (const [k, v] of Object.entries(vars)) {
		text = text.replaceAll(`{${k}}`, String(v));
	}
	return text;
}

export function translateCategoryLabel(name?: string | null): string {
	if (!name || !name.trim()) return i18n(I18nKey.uncategorized);
	const key = name.trim();
	const i18nKey = categoryLabelKeys[key];
	return i18nKey ? i18n(i18nKey) : key;
}
