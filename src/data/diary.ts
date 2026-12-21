// 日记数据配置
// 用于管理日记页面的数据

export interface DiaryItem {
	id: number;
	content: string;
	date: string;
	images?: string[];
	location?: string;
	mood?: string;
	tags?: string[];
}

// 示例日记数据
const diaryData: DiaryItem[] = [
	{
		id: 1,
		content:
			"完成初步的个人博客搭建, 使用了 Mizuki 模版, 还在不断完善中.<br/>期待未来能在这里记录更多的生活点滴和技术分享.",
		date: "2026-02-08T12:30:00Z",
		images: ["/images/diary/2026-02-08/README.webp"],
	},
	{
		id: 2,
		content:
			'自己DIY装了个机, 快乐.<br/>更多内容可以查看我的 <a href="/posts/26-03-06_personal-computer/" class="text-[var(--primary)] underline">装机分享博客</a>.',
		date: "2026-03-06T12:00:00Z",
		images: [
			"/images/diary/2026-03-06/PC1.jpg",
			"/images/diary/2026-03-06/PC2.webp",
			"/images/diary/2026-03-06/PC3.webp",
		],
	},
	{
		id: 3,
		content:
			"小黄鱼出掉了 ThinkBook. 10000购入, 6150卖出. 虽然还是有点舍不得, 但留着确实也没什么用了. 出给一个看重商务外观的卖家, 希望能继续发光发热~",
		date: "2026-03-20T14:02:00Z",
		images: [
			// "/images/diary/2026-03-20/ThinkBook1.jpg",
			// "/images/diary/2026-03-20/ThinkBook2.webp",
			// "/images/diary/2026-03-20/ThinkBook3.webp",
		],
	},
	{
		id: 4,
		content:
			'主机的风扇 RGB 总是有点小问题, 判断主板供电不足导致不能灯光全亮, 卖了一个按带按钮控制的SATA供电线, 但是默认彩虹光污染不喜欢. 昨天整了一个ARGB集线器, 可以遥控器/主板双控, 也终于算是"基本"解决. 为什么是基本呢? 因为问题其实可能不在于主板供电, 而在于软件对于灯珠的控制, 不能控制到不亮的那几个灯珠. 切换主板模式的时候原来不亮的部分还是不对, 索性用遥控器直接调一个模式固定了~',
		date: "2026-03-31T23:00:00Z",
		images: ["/images/diary/2026-03-31/argb.jpg"],
	},
	{
		id: 5,
		content: "平行世界里的一个我一定会和沈澜沧很像.",
		date: "2026-04-17T17:30:00Z",
		images: ["/images/diary/2026-04-17/kuishan_slc_gx.webp"],
	},
	{
		id: 6,
		content:
			'逛 IFS 手机店和电脑店有感.<br/>看了各家轻薄机, 荣耀卡卡的, 手感不好; 三星手感不错, 屏幕不赖; iPhone Air 唯一真神, 除了单扬确实没得说. 另一个神奇的事情是, 手感上 iPhone 17PM 居然比 17P 轻, 太奇怪了. 也去摸了一下之前关注过的vivo x ultra系列, x300ultra 这摄影规格确实不错, 不过这凸起也太厚了, 甚至背板和摄影模组相接处还用白色渐变来做掩盖. 最难受的其实还是这鬼手机专业模式都不能禁止它自动修图, 店员还反驳我说:"现在没有哪家手机不这样的." 直接就是屋檐了, 这修的这么狠, 只能说无法接受, 还是老老实实玩儿我的 z30 罢. <br/>电脑这块, 除了小米, 各家根本没展出自己的轻薄旗舰, 败兴. 小米确实轻, 但质感比 MBA 还是差了一大截. <br/>后面去 ROG 店里玩儿了一圈, 也是体验上了98x3d+5090+2k540的顶级外设, 在店员指导下打了人生第一把 csgo (因为店里机子没下其他游戏), 死斗(似乎是这个名字)kd0.8. 最后发现惊艳我的是48.5g的龙鳞2ace鼠标, 决定生日礼物就是它了!',
		date: "2026-04-18T19:28:00Z",
		// images: ["/images/diary/2026-04-18/kuishan_slc_gx.webp"],
	},
	{
		id: 7,
		content:
			"祝我生日快乐!<br/> 今日上午便是游戏日, 早闻死亡搁浅有生日特殊彩蛋, 结果我直接去打任务而没有触发, 晚上查了攻略才触发成功. 不过还是蛮有人情味的. 下午 334 全体成员去唱K, 然后晚餐吃了个干锅, 味道不错. 晚上吃了个奶油巧克力蛋糕, 完满.",
		date: "2026-04-21T23:00:00Z",
		images: ["/images/diary/2026-04-21/birthday_cake.png"],
	},
	{
		id: 8,
		content:
			"突然有一个想法: <br/>博德之门3 一大特色是制作组考虑了多种解题方式, 并对其都做了设计, 让玩家的奇思妙想能得到实现并获取正反馈. 我个人是十分推崇这种设计理念的, 但这对于制作组的要求很高: 一是要对自己的游戏足够熟悉(地图, 角色, 技能等), 二是要有足够的设计能力和想象能力, 三还要能尽量保证不重复(育碧: 你好). 这种设计难度和工作量都非常大, 但这种工作量大的事一般都会想到 AI.<br/> 所以我在想, 或许可以本地部署(防止泄露等问题)一个专门针对游戏设计的 AI, 将游戏的各种元素(地图, 角色, 技能等)都输入给它, 然后在设计阶段让它参与进来, 让它帮忙设计一些解题方式, 甚至在开发过程中持续提供一些新的设计思路. 这样既能保证设计的多样性和创新性, 又能大大减轻制作组的工作量. 我总感觉可能已经有游戏制作组在这么做了, 但确实没有听说过. 这种 AI 辅助 + 最后由专业关卡设计师来决策和落实的方式, 在我看来还是比较靠谱的.<br/> 但是! 对于 AI 实时和玩家交互的这种模式, 考虑到现在 AI 的能力, 我个人目前不太看好. 这种模式应该是 AI 参与游戏的终极形态之一, 但我对其稳定表现持怀疑态度. 理由就不说了, 大概了解 AI 的都能马上说出好多个实现障碍以及实施障碍.",
		date: "2026-04-22T23:00:00Z",
		// images: ["/images/diary/2026-04-21/birthday_cake.png"],
	},
	{
		id: 9,
		content:
			"5070Ti 堂堂上阵!<br/>小黄鱼蹲了半个多月, 6200拿下一张还不错的战斧豪华版, 比那些6800的传家宝好多了. 性能测试下来非常不错, 死亡搁浅 4k 全拉满开 DLSS 不开帧生成都有70帧, 地平线4 更是拉满能跑到 150, 符合预期, 十分满意<br/> Intel B580 也还是挺好的, 留着后面再装一套放家里用, 2k 还是畅玩了.",
		date: "2026-05-12T23:00:00Z",
		images: ["/images/diary/2026-05-12/5070Ti.webp"],
	},
	{
		id: 10,
		content:
			"改左手机箱, 寝室机位重新规划.<br/>宿舍的书柜简直无力吐槽, 桌面空间高度无法放下机箱, 放显示器也是及其局促, 都必须买个小桌才能保证正常使用. 最奇葩的还是书柜层高无法竖放大部分标准大小书籍, 不过这不在此次改造范围内了.<br/>昨晚逛b 站的时候发现CH270可以改左手机箱, 只需要把底座改一下方向就行. 只是之前理线有点极限, 导致调整花了一点时间, 不过依旧还是个把小时就弄好了, 基本恢复之前笔记本时期的布局.",
		date: "2026-05-24T09:30:00Z",
		images: [
			"/images/diary/2026-05-24/layout1.webp",
			"/images/diary/2026-05-24/layout2.webp",
		],
	},
	{
		id: 11,
		content:
			"收获一盒绿豆沙冰.<br/>飞扬群里看到有群友要m2螺丝, 没标校区以为是江安的, 就没回. 结果水了一会儿群之后刷集市, 看到这位bro发帖说自己是望江的(联系方式可查, 通过QQ号一致来确定). 于是群里回复送他了一个, bro太性情了骑车赶过来还带了一杯饮料, 可惜刚喝了牛奶无福消受.",
		date: "2026-05-26T23:15:00Z",
		images: ["/images/diary/2026-05-26/drink.webp"],
	},
	{
		id: 12,
		content:
		"重构了博客的视觉风格, 基于 AIHero. <br/> 减少了一些动效, 视觉设计相对更克制和简单. <br/> 本次重构时尝试了 Orca Bot 的工作模式, 主 Bot 为 Claude Opus 5.5, 负责整体风格的设计和计划安排, 以及对项目管理, 并发起 Sub-Agents (含 Gemini Neon, GPT 6.3-Astra, 6.2-sol, Deepseek-v4.1-flash-1017) <br/> 目前体验下来效果不错, 体验极佳, 而且主 Bot 的上下文增长十分可控.",
		date: "2026-12-15T23:00:00Z",
		images: ["/images/diary/2026-12-15/blog-new.webp"],
	}
];

// 获取日记统计数据
export const getDiaryStats = () => {
	const total = diaryData.length;
	const hasImages = diaryData.filter(
		(item) => item.images && item.images.length > 0,
	).length;
	const hasLocation = diaryData.filter((item) => item.location).length;
	const hasMood = diaryData.filter((item) => item.mood).length;

	return {
		total,
		hasImages,
		hasLocation,
		hasMood,
		imagePercentage: Math.round((hasImages / total) * 100),
		locationPercentage: Math.round((hasLocation / total) * 100),
		moodPercentage: Math.round((hasMood / total) * 100),
	};
};

// 获取日记列表（按时间倒序）
export const getDiaryList = (limit?: number) => {
	const sortedData = diaryData.sort(
		(a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
	);

	if (limit && limit > 0) {
		return sortedData.slice(0, limit);
	}

	return sortedData;
};

// 获取最新的日记
export const getLatestDiary = () => {
	return getDiaryList(1)[0];
};

// 根据ID获取日记
export const getDiaryById = (id: number) => {
	return diaryData.find((item) => item.id === id);
};

// 获取包含图片的日记
export const getDiaryWithImages = () => {
	return diaryData.filter((item) => item.images && item.images.length > 0);
};

// 根据标签筛选日记
export const getDiaryByTag = (tag: string) => {
	return diaryData
		.filter((item) => item.tags?.includes(tag))
		.sort(
			(a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
		);
};

// 获取所有标签
export const getAllTags = () => {
	const tags = new Set<string>();
	diaryData.forEach((item) => {
		if (item.tags) {
			item.tags.forEach((tag) => tags.add(tag));
		}
	});
	return Array.from(tags).sort();
};

export default diaryData;

