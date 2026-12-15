# AGENTS.md

本项目是 Asround 的 Astro 静态博客（暗色版）。改完代码后按下面的规则表自证，不要只说「做好了」。

## 交差规则表

| 规则 | 由什么拦住 |
|---|---|
| 正文与 UI 只允许 `TikTok Sans + 方正黑体-简体`，代码块与行内代码单独使用免费开源的 `JetBrains Mono`（SIL OFL 1.1），不得引入其他字体（含 `@fontsource`、`Geist`、`Georgia`、`Roboto`、`ui-serif/monospace` 等） | `pnpm check:fonts`（`scripts/check-fonts.mjs`）+ `scripts/prove-it.mjs` 的字体负向测试与浏览器 `getComputedStyle` 断言 |
| 正文排版必须随 `--reading-font-size` 相对缩放：引用块、标题、代码、KaTeX 公式都要等比变大 | `scripts/prove-it.mjs` Check 2（16px ↔ 22px 实测 + 刷新后 localStorage 持久化 + 重置） |
| 搜索高亮、正文定位、打印/PDF、分享海报、章节链接、图片恢复必须真的能用 | `pnpm test`（`scripts/prove-it.mjs`）截图存于 `.prove-it-screenshots/`，必须人工看一遍 |
| Astro 与 TypeScript 诊断必须干净 | `pnpm check`（`astro check`） |
| Cloudflare Pages 部署从 `master` 构建到 `dist` | `pnpm i && pnpm build`；发布前 `pnpm test` 与 `pnpm build && pnpm run test:prove` |

## 约定

- 字体只在 `src/styles/global.css` 的 `@font-face` 与 `--font-base` / `--font-code` 定义一次；不要在组件里另写字体栈，`body *` 的字体锁会覆盖你。唯一例外是 `.katex` 及其内部节点（保留 KaTeX 数学符号字体，否则 `≠`、`ℝ`、大括号会渲染错）以及 `code` / `pre` / `.expressive-code`（使用自托管的 `JetBrains Mono` + `方正黑体-简体`）。
- 正文尺寸统一用 `em`（不要用 `px`），否则 `--reading-font-size` 拖不动它，`prove-it` 会失败。
- 新增用户可见功能时，在 `scripts/prove-it.mjs` 里补一条真浏览器断言并截图，不要写 mock 测试。
- 提交前跑 `pnpm test`；有失败先修，不要带着失败交差。
- 新增的检查必须用真实犯过的错验证一次：把错放回去要报错，改回来要通过。
