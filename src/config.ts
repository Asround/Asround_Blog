// 站点配置 — 保留 style_black 扁平结构，合入多语言、字体压缩、加密/阅读/本地音乐与 permalink 配置。
import I18nKey from "./i18n/i18nKey";
import { toBcp47Lang } from "./utils/language-utils";

export const PAGE_SIZE = 8;

// 站点语言（兼容 i18n 目录键名：'zh_CN' | 'zh_TW' | 'en' | 'ja'）
export const SITE_LANG = "zh_CN";

export const font = {
	asciiFont: {
		fontFamily: "TikTokSans-VariableFont_opsz,slnt,wdth,wght",
		fontWeight: "400",
		localFonts: ["TikTokSans-VariableFont_opsz,slnt,wdth,wght.ttf"],
		enableCompress: true,
	},
	cjkFont: {
		fontFamily: "方正黑体-简体",
		fontWeight: "500",
		localFonts: ["方正黑体-简体.TTF"],
		enableCompress: true,
	},
};

export const site = {
	title: "Asround",
	subtitle: "桂香尘处减，练影月前空。",
	description: "桂香尘处减，练影月前空。",
	url: "https://asround-blog.pages.dev/",
	lang: toBcp47Lang(SITE_LANG),
	startDate: "2026-02-08",
	author: "Asround",
	logoDark: "/assets/home/default-logo-dark.svg",
	generateOgImages: true,
	font: {
		asciiFont: {
			fontFamily: "TikTokSans-VariableFont_opsz,slnt,wdth,wght",
			fontWeight: "400",
			localFonts: ["TikTokSans-VariableFont_opsz,slnt,wdth,wght.ttf"],
			enableCompress: true,
		},
		cjkFont: {
			fontFamily: "方正黑体-简体",
			fontWeight: "500",
			localFonts: ["方正黑体-简体.TTF"],
			enableCompress: true,
		},
	},
};

// 兼容原仓库 i18n 与工具函数的导入名
export const siteConfig = site;

// Kept disabled: custom permalink metadata is honored per article; global format is not generated.
export const permalinkConfig = {
	enable: false,
	format: "%postname%",
};

export const toc = {
	enable: true,
	depth: 6,
	defaultExpandedDepth: 3,
};

export const reading = {
	enable: true,
	defaultFontSize: 16,
	minFontSize: 14,
	maxFontSize: 22,
	step: 1,
};

export const banner = {
	title: "Asround",
	subtitles: [
		"杯子碰到一起，不是梦破碎的声音",
		"但愿我生产愿望的能力，胜于我实现愿望的能力",
		"大海没有时间，与沙子交谈，它永远忙于谱写浪涛",
		"花儿是眼里的一个季节，芬芳是心中的一个季节",
		"太阳即使在忧愁的时候，也要披上光明的衣裳",
	],
	desktop: [
		"/assets/desktop-banner/1.webp",
		"/assets/desktop-banner/2.webp",
		"/assets/desktop-banner/3.webp",
	],
	mobile: [
		"/assets/mobile-banner/1.webp",
		"/assets/mobile-banner/2.webp",
		"/assets/mobile-banner/3.webp",
	],
	carouselIntervalSec: 5,
	typewriter: {
		speed: 70,
		deleteSpeed: 40,
		pauseTime: 2000,
	},
};

export interface NavItem {
	name: string;
	i18nKey?: I18nKey;
	icon?: string;
	href?: string;
	external?: boolean;
	desktopOnly?: boolean;
	children?: {
		name: string;
		i18nKey?: I18nKey;
		icon?: string;
		href: string;
		external?: boolean;
	}[];
}

// 顶栏导航：主页 / 归档 / 课程资料 / 学习分享 / 链接▾ / 我的▾ / 关于▾
export const navLinks: NavItem[] = [
	{ name: "主页", i18nKey: I18nKey.home, icon: "home", href: "/" },
	{ name: "归档", i18nKey: I18nKey.archive, icon: "archive", href: "/archive/" },
	{
		name: "课程资料",
		i18nKey: I18nKey.navCourseResources,
		icon: "school",
		href: "/archive/?category=Learning%20Resource%20Sharing",
		desktopOnly: true,
	},
	{
		name: "学习分享",
		i18nKey: I18nKey.resources,
		icon: "bookmark",
		href: "/resources/",
	},
	{
		name: "链接",
		i18nKey: I18nKey.navLinks,
		icon: "link",
		children: [
			{ name: "GitHub", icon: "github", href: "https://github.com/Asround", external: true },
			{ name: "Bilibili", icon: "bilibili", href: "https://space.bilibili.com/396602889", external: true },
			{ name: "知乎", i18nKey: I18nKey.zhihu, icon: "zhihu", href: "https://www.zhihu.com/people/74-33-14-69-84", external: true },
		],
	},
	{
		name: "我的",
		i18nKey: I18nKey.navMy,
		icon: "user",
		children: [
			{ name: "随记", i18nKey: I18nKey.diary, icon: "notebook", href: "/diary/" },
			{ name: "相册", i18nKey: I18nKey.albums, icon: "image", href: "/albums/" },
			{ name: "我的设备", i18nKey: I18nKey.devices, icon: "devices", href: "/devices/" },
			{ name: "读书摘录", i18nKey: I18nKey.excerpts, icon: "book-open", href: "/excerpts/" },
		],
	},
	{
		name: "关于",
		i18nKey: I18nKey.navAbout,
		icon: "info",
		children: [
			{ name: "关于我", i18nKey: I18nKey.about, icon: "idcard", href: "/about/" },
			{ name: "友链", i18nKey: I18nKey.friends, icon: "friends", href: "/friends/" },
		],
	},
];

export const profile = {
	name: "Asround",
	bio: "桂香尘处减，练影月前空。",
	links: [
		{ name: "GitHub", href: "https://github.com/Asround", icon: "github" },
		{ name: "Bilibili", href: "https://space.bilibili.com/396602889", icon: "bilibili" },
		{ name: "知乎", href: "https://www.zhihu.com/people/74-33-14-69-84", icon: "zhihu" },
	],
};

export const announcement = {
	title: "公告",
	content: "欢迎阅读我的博客，希望这里有对你有价值的东西！",
	closable: true,
	link: {
		enable: true,
		text: "Learn More",
		url: "/about/",
	},
};

export const categoryLabelKeys: Record<string, I18nKey> = {
	"Learning Resource Sharing": I18nKey.categoryLearningResources,
	"Random Notes": I18nKey.categoryRandomNotes,
	Tutorial: I18nKey.categoryTutorial,
};

export const categoryLabels: Record<string, string> = {
	"Learning Resource Sharing": "学习资料",
	"Random Notes": "随笔",
	Tutorial: "教程",
};

export function categoryLabel(name?: string | null): string {
	if (!name || !name.trim()) return "未分类";
	const key = name.trim();
	return categoryLabels[key] ?? key;
}

export const license = {
	name: "CC BY-NC-SA 4.0",
	url: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
};

export const giscus = {
	enable: true,
	repo: "Asround/Asround_Blog_Comments",
	repoId: "R_kgDOVLxCwg",
	category: "文章评论",
	categoryId: "DIC_kwDOVLxCws4DIk0E",
	lang: "zh-CN",
};

export interface LocalMusicTrack {
	title: string;
	artist: string;
	url: string;
	cover?: string;
	lrc?: string;
	/** 曲目时长（秒），让歌单在元数据加载前就能显示正确时长 */
	duration?: number;
}

export const musicPlayer = {
	enable: true,
	mode: "local" as "meting" | "local",
	metingApi: "https://api.injahow.cn/meting/?server=:server&type=:type&id=:id&r=:r",
	id: "17742058095",
	server: "netease",
	type: "playlist",
	localPlaylist: [
		{
			title: "Loving Strangers",
			artist: "Russian Red",
			url: "/assets/music/loving-strangers.m4a",
			cover: "/assets/music/cover/loving-strangers.webp",
			duration: 229.3,
		},
		{
			title: "For All We Know",
			artist: "Carpenters",
			url: "/assets/music/for-all-we-know.m4a",
			cover: "/assets/music/cover/for-all-we-know.webp",
			duration: 152.6,
		},
		{
			title: "Lumière - Lumière à l'Aube",
			artist: "Lorien Testard",
			url: "/assets/music/lumiere-a-laube.m4a",
			cover: "/assets/music/cover/lumiere-a-laube.webp",
			duration: 232.1,
		},
		{
			title: "Villanelle",
			artist: "Jo Blankenburg",
			url: "/assets/music/villanelle.m4a",
			cover: "/assets/music/cover/villanelle.webp",
			duration: 237.1,
		},
		{
			title: "Silhouettes of You (Extended Edition)",
			artist: "Isaac Gracie",
			url: "/assets/music/silhouettes-of-you.m4a",
			cover: "/assets/music/cover/silhouettes-of-you.webp",
			duration: 297.4,
		},
	] as LocalMusicTrack[],
};
