// 站点配置 — 完全对应原博客 Asround_blog 的真实配置与文案，无新增虚构内容。

export const PAGE_SIZE = 8;

export const site = {
	title: "Asround",
	subtitle: "桂香尘处减，练影月前空。",
	description: "桂香尘处减，练影月前空。",
	url: "https://asround-blog.pages.dev/",
	lang: "zh-CN",
	startDate: "2026-02-08",
	author: "Asround",
	logoDark: "/assets/home/default-logo-dark.svg",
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
	href?: string;
	external?: boolean;
	desktopOnly?: boolean;
	children?: {
		name: string;
		href: string;
		external?: boolean;
	}[];
}

// 严格对应原站顶栏：主页 / 归档 / 课程资料 / 链接▾ / 我的▾ / 关于▾
export const navLinks: NavItem[] = [
	{ name: "主页", href: "/" },
	{ name: "归档", href: "/archive/" },
	{
		name: "课程资料",
		href: "/archive/?category=Learning%20Resource%20Sharing",
		desktopOnly: true,
	},
	{
		name: "链接",
		children: [
			{ name: "GitHub", href: "https://github.com/Asround", external: true },
			{ name: "Bilibili", href: "https://space.bilibili.com/396602889", external: true },
			{ name: "知乎", href: "https://www.zhihu.com/people/74-33-14-69-84", external: true },
		],
	},
	{
		name: "我的",
		children: [
			{ name: "随记", href: "/diary/" },
			{ name: "相册", href: "/albums/" },
			{ name: "我的设备", href: "/devices/" },
		],
	},
	{
		name: "关于",
		children: [
			{ name: "关于我", href: "/about/" },
			{ name: "友链", href: "/friends/" },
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

export const musicPlayer = {
	enable: true,
	metingApi: "https://api.injahow.cn/meting/?server=:server&type=:type&id=:id&r=:r",
	id: "17742058095",
	server: "netease",
	type: "playlist",
};
