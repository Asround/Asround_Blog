import { site } from "../config";

export function formatDateToYYYYMMDD(date: Date): string {
	return date.toISOString().substring(0, 10);
}

export function formatDateShort(date: Date | string): string {
	const d = typeof date === "string" ? new Date(date) : date;
	const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
	return `${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

export function formatDateCN(date: Date | string): string {
	const d = typeof date === "string" ? new Date(date) : date;
	return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function formatDateI18n(dateString: string): string {
	const date = new Date(dateString);
	return date.toLocaleDateString(site.lang || "zh-CN", {
		year: "numeric",
		month: "long",
		day: "numeric",
	});
}
