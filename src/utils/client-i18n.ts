export interface ClientI18nDict {
	copySuccessTick: string;
	baiduCopyLabel: string;
	copySectionLink: string;
	copySectionSuccess: string;
	copySectionFail: string;
	printImagesNotReady: string;
	codeCollapseToggle: string;
	codeCopyLabel: string;
	codeCopiedLabel: string;
	imageLoadFailed: string;
	imageRetry: string;
	imageViewOriginal: string;
	imageRetrying: string;
	imageLoadTimeout: string;
	mermaidRendering: string;
	mermaidRenderFailed: string;
	mermaidLoadFailed: string;
	inArticleSearchAria: string;
	inArticleNoMatch: string;
	inArticlePrevMatch: string;
	inArticleNextMatch: string;
	inArticleClose: string;
	inArticleCloseAria: string;
}

const FALLBACK: ClientI18nDict = {
	copySuccessTick: "已复制 ✓",
	baiduCopyLabel: "复制",
	copySectionLink: "复制本节链接",
	copySectionSuccess: "已复制本节链接",
	copySectionFail: "复制失败，请手动复制地址",
	printImagesNotReady: "部分图片尚未就绪，请稍后重试打印。",
	codeCollapseToggle: "折叠/展开代码块",
	codeCopyLabel: "复制代码",
	codeCopiedLabel: "已复制",
	imageLoadFailed: "图片加载失败",
	imageRetry: "重试",
	imageViewOriginal: "查看原图",
	imageRetrying: "正在重试…",
	imageLoadTimeout: "加载超时，可再次重试或查看原图",
	mermaidRendering: "正在渲染图表…",
	mermaidRenderFailed: "图表渲染失败，已显示原始源码。",
	mermaidLoadFailed: "图表库加载失败，已显示原始源码。",
	inArticleSearchAria: "正文搜索定位",
	inArticleNoMatch: "正文无匹配，可能命中标题或标签",
	inArticlePrevMatch: "上一个命中",
	inArticleNextMatch: "下一个命中",
	inArticleClose: "关闭",
	inArticleCloseAria: "关闭正文搜索高亮",
};

export function getClientI18n(): ClientI18nDict {
	if (typeof document === "undefined") return FALLBACK;
	const el = document.getElementById("ah-i18n");
	if (!el?.textContent) return FALLBACK;
	try {
		return { ...FALLBACK, ...(JSON.parse(el.textContent) as Partial<ClientI18nDict>) };
	} catch {
		return FALLBACK;
	}
}
