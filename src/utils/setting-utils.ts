import { reading } from "@/config";

const READING_FONT_SIZE_KEY = "reading-font-size";

export function normalizeReadingFontSize(value: number): number {
	const { minFontSize, maxFontSize, defaultFontSize, step } = reading;
	if (!Number.isFinite(value)) return defaultFontSize;
	return Math.min(
		maxFontSize,
		Math.max(minFontSize, minFontSize + Math.round((value - minFontSize) / step) * step),
	);
}

export function getReadingFontSize(): number {
	try {
		const stored = window.localStorage.getItem(READING_FONT_SIZE_KEY);
		return normalizeReadingFontSize(stored === null ? reading.defaultFontSize : Number(stored));
	} catch {
		return reading.defaultFontSize;
	}
}

export function setReadingFontSize(value: number): void {
	const size = normalizeReadingFontSize(value);
	document.documentElement.style.setProperty("--reading-font-size", `${size}px`);
	try {
		window.localStorage.setItem(READING_FONT_SIZE_KEY, String(size));
	} catch {
		// 禁用本地存储时仍允许调整当前页面。
	}
}
