import { site } from "../config";

const localeMap: Record<string, string> = {
	zh_cn: "zh-CN",
	zh_tw: "zh-TW",
	en: "en-US",
	en_us: "en-US",
	en_gb: "en-GB",
	en_au: "en-AU",
	ja: "ja-JP",
	ja_jp: "ja-JP",
	ko: "ko-KR",
	es: "es-ES",
	th: "th-TH",
	vi: "vi-VN",
	tr: "tr-TR",
	id: "id-ID",
	fr: "fr-FR",
	de: "de-DE",
	ru: "ru-RU",
	ar: "ar-SA",
};

export function resolveDateLocale(lang?: string): string {
	if (!lang || !lang.trim()) return "zh-CN";
	const key = lang.trim().toLowerCase().replace(/-/g, "_");
	return localeMap[key] || lang.trim().replace(/_/g, "-");
}

export function formatDateToYYYYMMDD(date: Date): string {
	return date.toISOString().substring(0, 10);
}

export function formatDateShort(date: Date | string): string {
	const d = typeof date === "string" ? new Date(date) : date;
	const months = [
		"JAN",
		"FEB",
		"MAR",
		"APR",
		"MAY",
		"JUN",
		"JUL",
		"AUG",
		"SEP",
		"OCT",
		"NOV",
		"DEC",
	];
	return `${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

export function formatDateCN(date: Date | string): string {
	const d = typeof date === "string" ? new Date(date) : date;
	return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function formatDateI18n(dateString: string | Date, lang = site.lang): string {
	const date = typeof dateString === "string" ? new Date(dateString) : dateString;
	const locale = resolveDateLocale(lang || "en");
	return date.toLocaleDateString(locale, {
		year: "numeric",
		month: "long",
		day: "numeric",
	});
}
