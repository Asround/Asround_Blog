# Asround Blog — Dark Obsidian Edition

个人博客（`https://asround-blog.pages.dev/`）的暗黑重置版，基于 **Astro 7** 构建。网站早期使用 [Mizuki](https://github.com/matsuzaka-yuki/Mizuki) 主题搭建，现已参考 [AI Hero](https://www.aihero.dev/) 的黑曜石细线暗黑设计语言进行了全面重构，并保留 `hue: 305` 紫罗兰主题色与全部自定义阅读体验。

## 主要特性

- **视觉风格（AI Hero 暗黑细线 + 原站 Hue 305 主题色）**：`#080808` 外画布 + `#0b0b0b` 居中 `1px` 细线画框 + `#c396f5`（`oklch(0.75 0.14 305)`）主题色。
- **免费自托管字体体系**：正文与 UI 严格使用 `TikTok Sans`（ASCII，OFL）+ `方正黑体-简体`（CJK，免费商用）；代码块与行内代码单独使用 `JetBrains Mono`（SIL OFL 1.1），均自托管于 `public/assets/font/` 并随 `--reading-font-size` 等比缩放。
- **跨页持续体验与全局组件**：
  - **顶栏与搜索**：原版 SVG Logo、带内联 SVG 图标（含 GitHub / Bilibili / 知乎）的多级导航、居中全文搜索弹窗（含高亮与大小写切换）、列表/网格布局切换。
  - **右下角音乐播放器与悬浮返顶**：基于 Astro `ClientRouter` + `transition:persist` 实现跨页不断歌，支持四态切换、进度条拖拽、音量调节、循环/随机模式与可展开歌单；上方自动避让圆形进度环返回顶部按钮。
  - **分页首页（`/`、`/2/`、`/3/`）**：通栏居中横幅轮播 + 5 句打字机文案 + 左侧资料/公告/分类/标签栏 + 列表/双列网格双视图与分页导航。
  - **专注文章阅读页**：宽版正文排版、KaTeX 公式、Expressive Code 代码高亮（行号、语言徽章、`code` 默认语言、悬停复制按钮、长代码折叠）、Mermaid 暗色图表、Fancybox 5 成组图片灯箱、`::baidu` 与 `::github` 卡片、右侧编号可折叠目录与字号调节（14px–22px）、阅读恢复、2x 分享海报、打印/PDF、协议水印许可卡、专题系列与 Giscus 评论（含 Markdown/KaTeX 语法帮助与容错重试）。
  - **全部独立页面**：`归档 (/archive/)`、`随记 (/diary/)`、`相册 (/albums/ & /albums/[id]/)`、`我的设备 (/devices/)`、`友链 (/friends/)`、`关于我 (/about/)`、独立 `/rss/` 与 `/atom/` 引导页及全文 `/rss.xml`、`/atom.xml`。

## 本地开发与验证

```bash
pnpm i
pnpm dev
pnpm check
pnpm run check:content
pnpm run test:node
pnpm test
pnpm build && pnpm run test:prove
pnpm preview
```

`pnpm test` 运行离线内容、Node、字体和 SEO 检查；`pnpm build && pnpm run test:prove` 用生产构建执行真实浏览器验收。部署使用 Cloudflare Pages Git 集成：`master` 分支，构建命令 `pnpm i && pnpm build`，输出目录 `dist`。
