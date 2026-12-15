# 前端视觉与交互差异图文对比报告（原项目 vs 本项目）

> **对比对象**：左侧均为原项目 `Asround_blog`（Mizuki 8.2 定制版），右侧均为本项目 `Asround_blog_style_black`（Obsidian 暗黑重排版）。  
> **阅读说明**：本文已精简为 **18 个最核心、可直观看到和体验到的前端差异点**，每一项均配备**同页面、同交互状态的真实浏览器双图横向对比**（截图位于 `./diff-screenshots/`），并在文末给出按差异严重度分级的 **建议调整清单（P0 / P1 / P2）**。  
> **说明**：除第 1 项特意展示原站浅色主题 + 调色盘外，第 2–18 项原站均切至暗色模式，便于在同一明暗条件下直接对比结构与功能差距。

---

## 目录与调整优先级速览

| 序号 | 对比模块 | 核心落差一句话总结 | 建议关注度 |
| :-: | :--- | :--- | :-: |
| 1 | [主题、调色盘与壁纸模式](#1-全局主题调色盘与壁纸模式) | 移除了明暗切换、0–360° 调色盘、全屏壁纸与 Swup 无刷新切页 | 视风格取舍 |
| 2 | [首页首屏 Hero 与水波纹](#2-首页首屏-hero横幅轮播与水波纹) | 65vh 通栏大图 + SVG 水波纹改为 304px 框内左右分栏 Hero | 保留新版即可 |
| 3 | [侧边栏、文章卡片与网格切换](#3-首页侧边栏文章卡片与双列网格) | 标签不再折叠、侧栏失去 sticky；双列网格升级为完整图文卡 | **P2** |
| 4 | [顶部导航栏与下拉菜单](#4-顶部导航栏与多级下拉菜单) | 去掉透明融图滚动态与导航图标，结构精简；手机抽屉滚屏后偏上 | **P1** |
| 5 | [移动端首页横幅与卡片](#5-移动端首页横幅与文章列表390px) | **手机端误复用桌面横图且列表隐藏文章封面** | **P0** |
| 6 | [全站搜索交互](#6-全站搜索交互内联下拉-vs-k-居中弹窗) | 顶栏内联下拉改为 `⌘K` 居中弹窗，支持方向键选择与最近文章默认列表 | 正向改进 |
| 7 | [右下角音乐播放器与返顶](#7-右下角音乐播放器与悬浮返回顶部核心落差) | **无展开面板/歌单/进度条/音量/循环，切页断歌，且无悬浮返回顶部** | **P0** |
| 8 | [文章页布局、左栏与控制栏](#8-文章阅读页布局左侧栏与阅读控制栏) | 移除文章页可呼出左栏；40px 窄图标条改为 272px 固定右栏 | **P1** |
| 9 | [文章目录（TOC）交互](#9-文章目录toc交互与进度指示) | 无悬浮球模式、无进度圆环、无编号徽章、无逐项折叠与自动滚动跟随 | **P1** |
| 10 | [代码块、引用与公式排版](#10-正文代码块引用块与数学公式排版) | 代码块失去行号/语言徽章/自定义复制与折叠；缺少 Mermaid 与加密解锁 | **P1** |
| 11 | [图片灯箱查看器](#11-图片灯箱查看器fancybox-vs-photoswipe) | Fancybox（同文成组翻页/缩略图/旋转/幻灯片）降级为 PhotoSwipe 单图打开 | **P0** |
| 12 | [分享海报弹窗](#12-文章分享海报弹窗) | 白底海报改为暗黑 Obsidian 海报，强锁 `TikTok Sans + 方正黑体` | 正向改进 |
| 13 | [搜索跳转正文高亮定位条](#13-站内搜索跳转后的正文高亮定位条) | 黄色高亮改为紫色高亮，功能对等，但底部定位条会与播放器重叠 | **P1** |
| 14 | [文末版权、上次编辑与 Giscus](#14-文末版权上次编辑专题系列与-giscus-评论区) | 缺少“距离上次编辑”提示卡、Giscus 语法帮助区与手动重试/限流细分 | **P1** |
| 15 | [归档页筛选与搜索](#15-归档页archive筛选与搜索) | 从单选升级为**多标签组合筛选 + 正文搜索 + 常驻摘要** | 正向改进 |
| 16 | [相册列表与详情布局](#16-相册列表与详情页布局albums) | 等比例相册末行从居中对齐（balanced）退回左对齐，且忽略 `layout` 字段 | **P2** |
| 17 | [日记、设备与友链子页](#17-日记设备与友链子页) | 设备页新增「全部 (33)」Tab；日记灯箱改同条成组；整体视觉统一 | 正向改进 |
| 18 | [Atom 订阅页与 404 页](#18-atom-订阅页与-404-错误页) | `/atom` 合并进 RSS 页失去独立说明与预览；404 新增原地站内搜索 | **P2** |

---

## 1. 全局主题、调色盘与壁纸模式

<table>
<thead>
<tr><th width="50%" align="left">原项目（Asround_blog）</th><th width="50%" align="left">本项目（Asround_blog_style_black）</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/01-orig-theme-palette.png" alt="原项目浅色主题与调色盘" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/01-new-theme-fixed.png" alt="本项目固定暗黑主题" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• 支持<b>明暗双主题切换</b>（带 300ms 圆形扩散过渡动画）。<br>• 顶栏提供 <b>0–360° 主题色相滑块</b>（可实时换色与重置）及<b>壁纸三态切换</b>（横幅 / 全屏透明轮播壁纸 / 无壁纸）。<br>• 依托 <b>Swup SPA</b> 实现无刷新切页、顶部进度条、错峰入场动画、2000px 自动缩放与 OverlayScrollbars 浮动细滚动条。</td><td width="50%" valign="top">• <b>固定暗黑 Obsidian 主题</b> + 固定紫罗兰 <code>#c396f5</code>（hue 305），移除明暗切换、调色盘与壁纸切换。<br>• 改为标准 <b>MPA 整页跳转</b>（无平滑过渡、切页会重置音乐播放器等运行时状态），取消卡片入场动画与自动缩放。<br>• 改为 <code>1456px</code> 居中细线画布 + 原生滚动条，全站强锁 <code>TikTok Sans + 方正黑体</code>。</td></tr>
</tbody>
</table>

> **差异判断**：暗黑单一视觉与去自动缩放属于本次重构的预期方向；但取消 Swup SPA 带来了**切页断歌**的明显副作用（详见第 7 项）。

---

## 2. 首页首屏 Hero、横幅轮播与水波纹

<table>
<thead>
<tr><th width="50%" align="left">原项目（Asround_blog）</th><th width="50%" align="left">本项目（Asround_blog_style_black）</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/02-orig-home-hero.png" alt="原项目首页首屏" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/02-new-home-hero.png" alt="本项目首页首屏" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• <b>65vh 全宽通栏横幅</b> + 底部 4 层视差动态 SVG 水波纹 + 下方卡片上叠遮盖。<br>• 标题与打字机文案居中压图；轮播 3s 自动切换，无指示点，支持触摸滑动。<br>• 第 2/3 页桌面变为无字大图、手机端直接隐藏横幅。</td><td width="50%" valign="top">• <b>1456px 细线框内 304px 左右分栏 Hero</b>：左侧大标题 + 随机起始打字机（带闪烁光标），右侧圆角插画窗。<br>• 无 SVG 水波纹；轮播改为 5s，新增<b>可点击圆点指示器</b>与切标签页暂停，无滑动手势。<br>• 第 2/3 页保留紧凑 Hero 与「第 X / Y 页」徽章。</td></tr>
</tbody>
</table>

> **差异判断**：桌面端 Hero 重排很克制、首屏文章露得更快，属于成功的视觉改版。

---

## 3. 首页侧边栏、文章卡片与双列网格

<table>
<thead>
<tr><th width="50%" align="left">原项目 · 列表模式与侧边栏</th><th width="50%" align="left">本项目 · 列表模式与侧边栏</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/03a-orig-home-list.png" alt="原项目文章列表" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/03a-new-home-list.png" alt="本项目文章列表" width="100%" /></td></tr>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/03b-orig-home-grid.png" alt="原项目双列网格" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/03b-new-home-grid.png" alt="本项目双列网格" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• 侧栏为多张独立圆角卡：<b>简介带打字机</b>；29 个标签触发 <code>&gt;20</code> 折叠阈值（显示 <b><code>⋯ 更多</code></b> 按钮）；分类栏 <b><code>sticky</code> 吸顶</b>。<br>• 列表卡片带圆角背景、左侧紫竖条、日期/分类/字数图标、右侧 28% 封面或竖条进入按钮。<br>• 双列网格下封面仍在右侧，导致标题换行偏挤。</td><td width="50%" valign="top">• 侧栏为 276px 细线分区：简介改为静态；<b>全部 29 个标签直接展开不折叠</b>（拉长侧栏）；<b>取消 <code>sticky</code> 吸顶</b>。<br>• 列表改为 1px 细线分隔行 + 纯等宽文字元信息 + 210px 16:9 右图，无入场动画。<br>• <b>双列网格改造成真正上下结构图文卡</b>（无封面时自动斜纹占位），观感比原版更整齐。</td></tr>
</tbody>
</table>

> **差异判断**：双列网格卡片是正向改进；但侧边栏 29 个标签全部铺开且取消 sticky，导致滚动阅读列表时左侧大片空白，建议恢复标签折叠与侧栏吸顶（P2）。

---

## 4. 顶部导航栏与多级下拉菜单

<table>
<thead>
<tr><th width="50%" align="left">原项目（Asround_blog）</th><th width="50%" align="left">本项目（Asround_blog_style_black）</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/04-orig-navbar-dropdown.png" alt="原项目顶栏与下拉菜单" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/04-new-navbar-dropdown.png" alt="本项目顶栏与下拉菜单" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• <code>semifull</code> 透明滚动顶栏（首屏融于大图，滚落后变圆角实底卡片）。<br>• 所有主导航与二级菜单项均带 <b>Material / 品牌图标</b>（如 GitHub、Bilibili、知乎图标 + 外链箭头）。<br>• 右侧集成搜索、调色盘、布局切换、壁纸切换、明暗切换（移动端另有 TOC 按钮）。</td><td width="50%" valign="top">• 固定吸顶半透明暗色条（<code>#0b0b0b/90</code> + 背景模糊），无首屏融图过渡。<br>• 导航项改为纯文字无图标（仅外链保留 <code>↗</code>），下拉改点击/悬停通用面板。<br>• 右侧仅保留 <code>搜索 ⌘K</code> 按钮与首页布局切换按钮。<br>• <b>已知细节问题</b>：移动端汉堡菜单抽屉按绝对定位展开，页面滚下去后再点汉堡会展开在视口上方看不见。</td></tr>
</tbody>
</table>

> **差异判断**：顶栏简洁度符合暗黑风，但**移动端抽屉滚屏后定位错位**属于明显交互 Bug，建议修复（P1）。

---

## 5. 移动端首页横幅与文章列表（390px）

<table>
<thead>
<tr><th width="50%" align="left">原项目 · 手机端首屏与文章卡</th><th width="50%" align="left">本项目 · 手机端首屏与文章卡</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/05a-orig-mobile-hero.png" alt="原项目移动端首屏" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/05a-new-mobile-hero.png" alt="本项目移动端首屏" width="100%" /></td></tr>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/05b-orig-mobile-cards.png" alt="原项目移动端卡片" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/05b-new-mobile-cards.png" alt="本项目移动端卡片" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• 手机端调用专属 <b><code>mobile-banner/1..3.webp</code> 竖版横幅</b>，人物构图完整不裁头。<br>• 手机端文章卡片顶部展示 <b>20vh 完整封面图</b>，图文识别度高。</td><td width="50%" valign="top">• <code>mobile-banner</code> 三张竖图<b>完全未被引用</b>，手机端强行把桌面横图裁成 168px 窄条。<br>• <b>手机端文章列表隐藏了全部封面图</b>，变成纯文字条目列表。</td></tr>
</tbody>
</table>

> **差异判断**：手机端同时丢失了竖版横幅与文章封面，视觉信息量明显缩水，建议优先补回（P0）。

---

## 6. 全站搜索交互（内联下拉 vs ⌘K 居中弹窗）

<table>
<thead>
<tr><th width="50%" align="left">原项目（Asround_blog）</th><th width="50%" align="left">本项目（Asround_blog_style_black）</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/06-orig-search.png" alt="原项目顶栏内联搜索" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/06-new-search.png" alt="本项目居中搜索弹窗" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• 顶栏右侧<b>内联展开搜索框</b> + 下拉结果面板（悬停时隐藏 xl 导航避免拥挤）。<br>• 支持匹配大小写、高亮标题/摘要/标签；空输入时不展示默认列表，不支持方向键上下选结果。</td><td width="50%" valign="top">• 改为 <b><code>⌘K / Ctrl+K / /</code> 居中模态弹窗</b>（带背景遮罩）。<br>• 保留匹配大小写、去重与 <code>&lt;mark&gt;</code> 高亮，<b>新增空态显示最近 7 篇文章、键盘 <code>↑/↓/Enter/Esc</code> 导航</b>。<br>• 开发环境静默回退 JSON 索引，但索引彻底失败时无专门错误提示。</td></tr>
</tbody>
</table>

> **差异判断**：居中弹窗 + 快捷键 + 键盘导航整体比原版更顺手，属于正向改进。

---

## 7. 右下角音乐播放器与悬浮返回顶部（核心落差）

<table>
<thead>
<tr><th width="50%" align="left">原项目 · 展开大面板（进度/模式/音量）</th><th width="50%" align="left">本项目 · 单行迷你条（无展开面板）</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/07a-orig-music-expanded.png" alt="原项目音乐播放器展开面板" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/07a-new-music-bar.png" alt="本项目音乐播放器单行条" width="100%" /></td></tr>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/07c-orig-music-playlist.png" alt="原项目展开歌单抽屉" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/07b-new-music-collapsed.png" alt="本项目仅支持折叠为小圆钮" width="100%" /></td></tr>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/07b-orig-music-mini-btt.png" alt="原项目迷你态与悬浮返回顶部" width="100%" /></td><td width="50%" valign="top"><b>本项目无对应悬浮返回顶部控件</b><br><br>• 页面右下角不存在全局悬浮返回顶部按钮。<br>• 仅文章页 ≥1120px 右栏提供小号「回到顶部 ↑」，以及页面最底部页脚有「↑ TOP」；手机和平板浏览长页时无法随时一键回顶。<br>• 且固定播放器在滚到底时会压住页脚 TOP 胶囊，也与底部搜索定位条存在遮挡。</td></tr>
<tr><td width="50%" valign="top">• <b>四态切换</b>：48px 隐藏圆球（播放音波动效）→ 280px 迷你条 → 320px 展开大面板 → <b>可展开歌单抽屉</b>（显示曲目编号/封面/当前高亮/点击任意切歌）。<br>• <b>完整控音</b>：可点进度条 + <code>m:ss/m:ss</code> 时间、随机播放、不循环/单曲/列表三态循环、静音 + 拖拽音量滑块（记住音量）、彻底隐藏、红色报错提示条与 15s 超时。<br>• <b>跨页不断歌</b>：挂载在 Swup 切换区外，换页持续播放。<br>• 右下角配有 60px 主题色悬浮 <b>BackToTop</b> 按钮（滚过 25vh 滑入）。</td><td width="50%" valign="top">• <b>大幅精简</b>：仅 268px 单行条 + 折叠小圆钮（纯 Unicode 符号 <code>‹ › – ▶</code>）。<br>• <b>全部缺失</b>：无进度条、无时间、无音量/静音、无随机/单曲循环切换（强制无限列表循环）、<b>无法展开歌单选歌</b>、无法彻底隐藏。<br>• <b>换页即断歌</b>：MPA 整页刷新后中断播放并重回第一首；API 失败直接隐藏无提示，单曲失败可能无限静默跳过。<br>• 无移动端响应式尺寸适配。</td></tr>
</tbody>
</table>

> **差异判断**：这是全站**前后落差最大、最影响实际使用**的模块（音乐播放器功能完整度大幅倒退 + 切页断歌 + 缺失全局悬浮返顶），强烈建议列为 **P0 优先恢复项**。

---

## 8. 文章阅读页布局、左侧栏与阅读控制栏

<table>
<thead>
<tr><th width="50%" align="left">原项目（Asround_blog）</th><th width="50%" align="left">本项目（Asround_blog_style_black）</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/08-orig-article-layout.png" alt="原项目文章阅读页布局" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/08-new-article-layout.png" alt="本项目文章阅读页布局" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• 左侧边栏默认收起，<b>屏幕左边缘常驻 <code>&gt;</code> 箭头</b>可随时呼出个人资料/分类/标签，并自动借用外侧空白不挤压正文。<br>• 右侧为 <b>40px 窄竖条图标工具栏</b>（<code>Aa</code> 字号弹窗、明暗切换、目录开关、分享、打印、评论），不展开目录时正文视野极宽。<br>• 字号调节（14–22px）收在 <code>Aa</code> 浮层内，仅桌面生效。</td><td width="50%" valign="top">• 文章页<b>完全移除了左侧边栏与呼出按钮</b>。<br>• 右侧改为 <b>固定 272px 常驻整栏</b>（顶部进度条 + 百分比、常驻字号滑块与 A-/16/A+、目录、6 宫格快捷操作），无论是否看目录都固定占位。<br>• <b>正向改进</b>：字号 14–22px 在全宽度下生效，且引用块/标题/代码/公式全部严格等比缩放；新增文首「复制链接 / 评论」按钮。</td></tr>
</tbody>
</table>

> **差异判断**：272px 右栏操作更直白，但无法收起右栏/无法呼出左栏，小屏笔记本上正文有效宽度不如原版灵活（建议给右栏或目录增加折叠能力，P1）。

---

## 9. 文章目录（TOC）交互与进度指示

<table>
<thead>
<tr><th width="50%" align="left">原项目（Asround_blog）</th><th width="50%" align="left">本项目（Asround_blog_style_black）</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/09-orig-toc-panel.png" alt="原项目目录与进度圆环" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/09-new-toc-rail.png" alt="本项目右栏目录" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• 支持<b>侧栏常驻面板 / 60px 悬浮球</b>双模式一键切换并持久记住。<br>• 目录开关外圈带 <b>SVG 阅读进度圆环</b>；目录项带 <b><code>1. / 2-1. / •</code> 编号徽章</b>、<b>逐项折叠箭头</b>、整行紫色高亮底，且长目录会随滚动<b>自动跟随当前章节</b>。<br>• 移动端顶栏内置 TOC 按钮点击弹出浮层目录。</td><td width="50%" valign="top">• 仅保留单一直出右栏目录，<b>无悬浮球模式、无 SVG 进度圆环</b>（改为顶部 2px 进度条 + 百分比）。<br>• <b>无编号徽章、无逐项折叠箭头</b>（仅右上角一个「全部展开 / 仅看二级」总开关），且<b>长目录不会自动滚动跟随当前高亮项</b>。<br>• 移动端改为正文顶部的折叠 <code>&lt;details&gt;</code> 目录条（点击跳转后自动收起，但滚到文末时需先回顶部才能看目录）。</td></tr>
</tbody>
</table>

> **差异判断**：长文章（如夏令营、STA、微电子课程分享）下，缺少「目录自动滚动跟随当前章节」和「移动端随时呼出目录」较影响阅读效率，建议补回（P1）。

---

## 10. 正文代码块、引用块与数学公式排版

<table>
<thead>
<tr><th width="50%" align="left">原项目 · 代码块（JetBrains Mono + 行号）</th><th width="50%" align="left">本项目 · 代码块（TikTok Sans + 无行号）</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/10a-orig-codeblock.png" alt="原项目代码块" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/10a-new-codeblock.png" alt="本项目代码块" width="100%" /></td></tr>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/10b-orig-quote-math.png" alt="原项目引用与公式" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/10b-new-quote-math.png" alt="本项目引用与公式" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• 代码块使用 <code>JetBrains Mono</code>、<b>默认显示行号</b>、右上角<b>语言徽章</b>、自定义中文勾选复制按钮与长代码额外折叠按钮。<br>• 内置 <b>Mermaid 流程图渲染</b>（明暗自动换肤）与<b>文章前端密码解锁</b>能力；Admonition 提示块带图标；GitHub 卡片有加载骨架屏。</td><td width="50%" valign="top">• 代码块按全站字体规范使用 <code>TikTok Sans + 方正黑体</code>，但<b>移除了行号、语言徽章、自定义复制按钮与长代码折叠按钮</b>（退回默认英文 <code>Copy</code>）。<br>• <b>缺少 Mermaid 渲染</b>（写 <code>```mermaid</code> 会直接显示源码）与<b>加密文章保护</b>；Admonition 缺图标；GitHub 卡片无骨架屏。<br>• <b>正向改进</b>：引用块修复为规范字体且完整跟随字号缩放，视觉干净利落。</td></tr>
</tbody>
</table>

> **差异判断**：引用块与 KaTeX 公式排版现已修复完善；但代码块行号、语言徽章、长代码折叠与 Mermaid 渲染对技术博客很实用，建议补回（P1）。

---

## 11. 图片灯箱查看器（Fancybox vs PhotoSwipe）

<table>
<thead>
<tr><th width="50%" align="left">原项目（Fancybox 5）</th><th width="50%" align="left">本项目（PhotoSwipe）</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/11-orig-lightbox.png" alt="原项目 Fancybox 灯箱" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/11-new-lightbox.png" alt="本项目 PhotoSwipe 灯箱" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• 全文章所有图片（含封面）<b>自动成组</b>（如图 <code>3 / 13</code>），可直接左右切换连续浏览整篇配图。<br>• 底部带<b>缩略图预览条</b>，右上角带<b>放大、幻灯片播放、全屏、缩略图开关、关闭</b>（相册中另有旋转/翻转）。</td><td width="50%" valign="top">• 文章页<b>每张图单独打开</b>（无法在灯箱内左右切看同文其他配图），且文章封面与带链接图片无法打开灯箱。<br>• 工具栏极简（仅关闭/缩放），<b>移除缩略图条、全屏按钮、幻灯片、旋转与翻转</b>。</td></tr>
</tbody>
</table>

> **差异判断**：像《STA》《夏令营》这种含十几到三十多张图的技术/游记文章，点开一张图后不能左右翻看下一张图会非常不便，建议至少在文章页恢复**同文成组左右切图**（P0）。

---

## 12. 文章分享海报弹窗

<table>
<thead>
<tr><th width="50%" align="left">原项目（浅色海报）</th><th width="50%" align="left">本项目（暗黑 Obsidian 海报）</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/12-orig-poster.png" alt="原项目分享海报" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/12-new-poster.png" alt="本项目分享海报" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• 白底圆角海报卡，封面上叠加半透明大号日期徽章，底部浅紫光晕装饰；Canvas 字体含 Roboto/系统字体回退。<br>• 底部按钮：复制链接 + 保存海报（无原生分享与复制图片）。</td><td width="50%" valign="top">• <b>暗黑 Obsidian 风格海报卡</b>（顶部紫色细条 + <code>2026.10.02</code> 独立日期行），与暗色站内风格高度统一。<br>• <b>等待并强锁 <code>TikTok Sans + 方正黑体</code> 渲染</b>；同时新增文首、版权卡、右栏三处复制链接入口。</td></tr>
</tbody>
</table>

> **差异判断**：暗黑海报质感与字体一致性优于原版，建议直接保留。

---

## 13. 站内搜索跳转后的正文高亮定位条

<table>
<thead>
<tr><th width="50%" align="left">原项目（黄色高亮）</th><th width="50%" align="left">本项目（紫色高亮）</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/13-orig-search-hit.png" alt="原项目正文高亮定位条" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/13-new-search-hit.png" alt="本项目正文高亮定位条" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• 从搜索/归档带 <code>?highlight=...</code> 进入后，正文自动以<b>明黄色 <code>&lt;mark&gt;</code></b> 高亮并滚动至第一处命中。<br>• 底部居中悬浮条显示「关键词 <code>1 / 2</code> · 上一个命中 · 下一个命中 · 关闭」。</td><td width="50%" valign="top">• 核心逻辑完全对等，命中高亮改用<b>主题紫底 <code>&lt;mark&gt;</code></b> 与整站色调统一。<br>• <b>视觉细节差异</b>：窄屏/移动端下底部居中定位条与右下角固定音乐播放器处于同一底部层级，可能互相压盖。</td></tr>
</tbody>
</table>

> **差异判断**：核心能力已完整还原，仅需在窄屏下做好底部浮层避让（P1）。

---

## 14. 文末版权、上次编辑、专题系列与 Giscus 评论区

<table>
<thead>
<tr><th width="50%" align="left">原项目（Asround_blog）</th><th width="50%" align="left">本项目（Asround_blog_style_black）</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/14-orig-footer-giscus.png" alt="原项目文末与 Giscus 评论区" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/14-new-footer-giscus.png" alt="本项目文末与 Giscus 评论区" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• 版权卡带完整文章 URL 与大型 <b>CC 水印图标</b>。<br>• Giscus 评论区内置可折叠 <b>「Markdown 与公式写法」语法帮助区</b>，具备慢加载提示、GitHub 限流/配置报错区分、草稿切换保护与<b>手动重试/刷新按钮</b>，且跟随明暗换肤。<br>• 评论下方配有<b>实时跳秒的「距离上次编辑……部分信息可能已经过时」提示卡</b>。</td><td width="50%" valign="top">• 版权卡改为简洁细线卡（保留 CC BY-NC-SA 4.0 与新增一键复制链接按钮，去掉文章 URL 行与 CC 水印）。<br>• Giscus 精简为单一暗黑容器与统一失败提示，<b>移除了 Markdown/KaTeX 语法帮助区、慢加载/限流细分与手动重试按钮</b>。<br>• <b>移除「距离上次编辑」过时提醒卡片</b>；上下篇导航由 frontmatter 指定改为按时间自动计算。</td></tr>
</tbody>
</table>

> **差异判断**：你的博客有大量数学与微电子硬核文章，Giscus 的「Markdown 与公式写法」提示和加载失败重试按钮对访客非常友好，建议补回（P1）。

---

## 15. 归档页（`/archive`）筛选与搜索

<table>
<thead>
<tr><th width="50%" align="left">原项目（Asround_blog）</th><th width="50%" align="left">本项目（Asround_blog_style_black）</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/15-orig-archive.png" alt="原项目归档页" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/15-new-archive.png" alt="本项目归档页" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• 分类与标签均为<b>下拉单选框</b>，每次只能按单个标签筛选。<br>• 关键词仅搜标题/摘要/标签，不搜正文；默认列表不展示文章摘要。</td><td width="50%" valign="top">• 分类改胶囊栏，标签升级为<b>可展开的多标签组合筛选</b>（点击条目上标签亦可叠加），新增正文关键词匹配与常驻摘要预览。<br>• 额外新增 <code>/posts/</code> 别名路由（未入导航）。</td></tr>
</tbody>
</table>

> **差异判断**：归档页筛选效率与信息密度显著强于原版，属于正向改进。

---

## 16. 相册列表与详情页布局（`/albums`）

<table>
<thead>
<tr><th width="50%" align="left">原项目 · 相册列表与等比例相册末行</th><th width="50%" align="left">本项目 · 相册列表与等比例相册末行</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/16a-orig-albums.png" alt="原项目相册列表" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/16a-new-albums.png" alt="本项目相册列表" width="100%" /></td></tr>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/16b-orig-album-detail.png" alt="原项目相册详情末行居中" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/16b-new-album-detail.png" alt="本项目相册详情末行左对齐" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• 列表页为圆角阴影卡（1024px 起 3 列），详情图片带懒加载扫光骨架屏。<br>• 等比例相册走 <b><code>balanced</code> 布局：末行不足 3 张时整体居中</b>（如图末张图居中），且尊重 <code>info.json</code> 的 <code>layout</code> 配置。<br>• 详情页灯箱为 Fancybox（含旋转/翻转/幻灯片/缩略图）。</td><td width="50%" valign="top">• 列表页为暗黑细线卡（1120px 才 3 列），图片新增轻悬停放大但去掉骨架屏。<br>• <b>完全忽略 <code>album.layout</code></b>，纯按图片比例自动分流；等比例相册末行退回<b>左对齐网格</b>（如图末张图靠左空出两格）。<br>• 详情页 PhotoSwipe 支持同相册左右翻页（首尾循环），但无缩略图/旋转/幻灯片。</td></tr>
</tbody>
</table>

> **差异判断**：相册末行居中（balanced）原本是专门优化过的视觉细节，若希望游戏截图集更对称美观，可轻松加回（P2）。

---

## 17. 日记、设备与友链子页

<table>
<thead>
<tr><th width="50%" align="left">原项目 · 日记 / 设备 / 友链</th><th width="50%" align="left">本项目 · 日记 / 设备 / 友链</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/17a-orig-diary.png" alt="原项目日记页" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/17a-new-diary.png" alt="本项目日记页" width="100%" /></td></tr>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/17b-orig-devices.png" alt="原项目设备页" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/17b-new-devices.png" alt="本项目设备页" width="100%" /></td></tr>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/17c-orig-friends.png" alt="原项目友链页" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/17c-new-friends.png" alt="本项目友链页" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• <b>日记</b>：相对时间构建期写死；每张配图单独成灯箱组（无法切看同条其他图）。<br>• <b>设备</b>：仅按分类逐 Tab 查看（无「全部」Tab），切换有淡入动画。<br>• <b>友链</b>：圆角卡片 + 图标标签，按固定顺序展示。</td><td width="50%" valign="top">• <b>日记</b>：相对时间改为客户端实时计算；<b>同一条日记的多图成组可在灯箱左右切换</b>。<br>• <b>设备</b>：<b>新增「全部 (33)」Tab</b> 一次总览全部设备，去除了切换动画。<br>• <b>友链</b>：暗黑细线双列卡，视觉信息对等，同样按固定顺序展示。</td></tr>
</tbody>
</table>

> **差异判断**：这三个子页整体改动合理，设备「全部」Tab 与日记同条灯箱成组均为正向改进。

---

## 18. Atom 订阅页与 404 错误页

<table>
<thead>
<tr><th width="50%" align="left">原项目 · Atom 订阅页与 404 页</th><th width="50%" align="left">本项目 · Atom 订阅页与 404 页</th></tr>
</thead>
<tbody>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/18a-orig-atom.png" alt="原项目 Atom 订阅页" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/18a-new-atom.png" alt="本项目 Atom 订阅页" width="100%" /></td></tr>
<tr><td width="50%" valign="top"><img src="./diff-screenshots/18b-orig-404.png" alt="原项目 404 页" width="100%" /></td><td width="50%" valign="top"><img src="./diff-screenshots/18b-new-404.png" alt="本项目 404 页" width="100%" /></td></tr>
<tr><td width="50%" valign="top">• <code>/atom/</code> 为<b>独立 Atom 引导页</b>（专属 Atom 图标、<code>atom.xml</code> 一键复制、最新 6 篇带摘要文章预览）。<br>• <code>/404/</code> 居中大号 404 数字 + 叹号图标 + 返回首页/归档/搜索文章链接。</td><td width="50%" valign="top">• <code>/atom/</code> <b>直接复用 RSS 页模板</b>，失去独立 Atom 引导与最新 6 篇带摘要预览。<br>• <code>/404/</code> 改暗黑徽标风格，并<b>新增原地唤起站内搜索弹窗</b>与跳转归档聚焦搜索，找回文章更快捷。</td></tr>
</tbody>
</table>

> **差异判断**：404 页体验升级；`/atom/` 若介意与 `/rss/` 完全雷同，可补回独立标题与最新 6 篇摘要预览（P2）。

---

## 十九、建议优先调整清单（仅聚焦差异过大或影响体验项）

下面按**对日常访问与阅读体验的实际影响**分为三档，你可以直接勾选编号告诉我需要恢复或调整哪些项：

### P0 · 前后落差过大，强烈建议优先补齐

1. **完整还原右下角音乐播放器（第 7 项）**
   - 补回**展开大面板**与**可展开歌单抽屉**（显示曲目数、封面、当前高亮、点击选歌）；
   - 补回**进度条拖拽与实时时间**、**音量滑块 + 静音 + 记忆**、**随机 / 单曲 / 列表三态循环**、**隐藏态圆球**、以及接口失败时的轻提示（不再无声消失）；
   - 同步评估**跨页不断歌方案**（如启用 Astro ClientRouter / `transition:persist` 持久挂载音乐播放器，在保持现有暗黑视觉不变的前提下实现切页不断歌）。
2. **补回全局悬浮「返回顶部」按钮并解决底部浮层避让（第 7、13 项）**
   - 在右下角播放器上方（滚过首屏后滑入）提供清晰的返回顶部浮钮，覆盖手机与平板；
   - 调整搜索定位条、页脚 TOP 与播放器的响应式间距，消除互相遮挡。
3. **文章页图片灯箱恢复「同文成组左右切图」（第 11 项）**
   - 将文章正文所有图片（含封面）纳入同一个 PhotoSwipe 画廊组（或换回 Fancybox），至少支持打开任意一张图后直接 `← / →` 连续浏览整篇文章的全部配图并显示 `3 / 13` 计数。
4. **修复移动端首页横幅与文章封面缺失（第 5 项）**
   - 移动端（`<768px`）正确加载已有的 `mobile-banner/1..3.webp` 竖版横幅；
   - 移动端文章列表恢复显示文章封面缩略图（如卡片顶部 16:9 封面）。

### P1 · 高频阅读与交互细节，建议按需补齐

5. **修复移动端汉堡菜单抽屉在滚屏后定位偏上的问题（第 4 项）**
   - 改为 `position: fixed` 锚定在吸顶顶栏正下方，保证页面滚到任何位置都能正常点开菜单。
6. **增强文章目录（TOC）与右栏体验（第 8、9 项）**
   - 为长目录补回**自动滚动跟随当前高亮章节**（防止读到后半篇时目录停在顶部）；
   - 为桌面右栏/目录增加**一键收起/展开**开关，并在移动端提供滚屏后也能随时呼出的**悬浮 TOC 按钮**（不必滚回文首找 `<details>`）。
7. **增强代码块可读性与 Mermaid 支持（第 10 项）**
   - 在严格遵守 `TikTok Sans + 方正黑体` 字体锁的前提下，为 Expressive Code 补回**行号**、**右上角语言徽章**、**中文复制成功提示**与长代码折叠；
   - 如后续写作会画流程图/时序图，补回 **Mermaid** 暗色渲染插件。
8. **补回 Giscus 评论区语法帮助区与容错重试（第 14 项）**
   - 恢复可折叠的「Markdown 与公式写法」提示、慢加载提示与手动「重试加载」按钮；按需决定是否恢复文末「距离上次编辑」提醒卡。

### P2 · 锦上添花类（看个人审美偏好）

9. **首页侧边栏恢复标签折叠与分类吸顶（第 3 项）**：标签超过 20 个时折叠并给「展开更多」，避免左侧栏过长。
10. **相册详情恢复等比例末行居中（第 16 项）**：尊重 `info.json` 的 `layout` 字段，对游戏截图等比例相册恢复 `balanced` 末行居中对齐。
11. **独立 `/atom/` 订阅页预览（第 18 项）**：补回 Atom 专属标题与最新 6 篇带摘要预览列表。
