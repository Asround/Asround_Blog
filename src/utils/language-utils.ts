/**
 * 将站点语言配置转换为标准 BCP-47 标签（用于 <html lang>、RSS/Atom、JSON-LD 等）
 * 例如：zh_CN -> zh-CN, zh_TW -> zh-TW, en -> en, ja -> ja
 */
export function toBcp47Lang(langCode?: string): string {
	if (!langCode || !langCode.trim()) return "zh-CN";
	const normalized = langCode.trim().replace(/_/g, "-");
	const exactMap: Record<string, string> = {
		"zh-cn": "zh-CN",
		"zh-tw": "zh-TW",
		"en-us": "en-US",
		"en-gb": "en-GB",
		"en-au": "en-AU",
		"ja-jp": "ja-JP",
		en: "en",
		ja: "ja",
	};
	return exactMap[normalized.toLowerCase()] ?? normalized;
}

/**
 * 将站点语言配置转换为 i18n 目录键名（zh_CN / zh_TW / en / ja）
 */
export function toI18nLang(langCode?: string): string {
	if (!langCode || !langCode.trim()) return "en";
	const normalized = langCode.trim().replace(/-/g, "_");
	const exactMap: Record<string, string> = {
		zh_cn: "zh_CN",
		zh_tw: "zh_TW",
		en: "en",
		en_us: "en",
		en_gb: "en",
		en_au: "en",
		ja: "ja",
		ja_jp: "ja",
	};
	return exactMap[normalized.toLowerCase()] ?? normalized;
}

/**
 * 获取语言的显示名称
 * @param langCode 语言代码（配置文件格式、BCP-47 格式或翻译服务格式）
 * @returns 语言的显示名称
 */
export function getLanguageDisplayName(langCode: string): string {
	const languageNames: Record<string, string> = {
		zh_CN: "简体中文",
		"zh-CN": "简体中文",
		zh_TW: "繁體中文",
		"zh-TW": "繁體中文",
		en: "English",
		ja: "日本語",
		ko: "한국어",
		es: "Español",
		th: "ไทย",
		vi: "Tiếng Việt",
		tr: "Türkçe",
		id: "Bahasa Indonesia",
		fr: "Français",
		de: "Deutsch",
		ru: "Русский",
		ar: "العربية",
		// 翻译服务格式
		chinese_simplified: "简体中文",
		chinese_traditional: "繁體中文",
		english: "English",
		japanese: "日本語",
		korean: "한국어",
		spanish: "Español",
		thai: "ไทย",
		vietnamese: "Tiếng Việt",
		turkish: "Türkçe",
		indonesian: "Bahasa Indonesia",
		french: "Français",
		german: "Deutsch",
		russian: "Русский",
		arabic: "العربية",
	};

	return languageNames[langCode] || languageNames[toI18nLang(langCode)] || langCode;
}
