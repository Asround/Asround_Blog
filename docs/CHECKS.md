# 检查与验证

## 日常检查

```sh
pnpm check
pnpm run check:content
pnpm run test:node
pnpm run check:images
pnpm run check:links
pnpm run check:fonts
pnpm run check:seo
pnpm test
```

`pnpm test` 汇总内容检查、Node 测试、字体策略及 SEO 检查。构建前应确保以上检查通过；内容检查可提示旧资源目录等整理警告。

## 发布前浏览器验证

```sh
pnpm build && pnpm run test:prove
```

`test:prove` 用本地真实浏览器覆盖字体负向断言、阅读尺寸、搜索、打印、分享海报、图片恢复、页面导航、评论组件及运行时错误。截图输出在 `.prove-it-screenshots/`，应人工检查。第三方服务白名单错误会单独说明；本地页面错误和 console error 不允许忽略。

## CI/部署

Cloudflare Pages Git 集成从 `master` 执行 `pnpm i && pnpm build`，发布 `dist/`。任何更改不要直接触碰构建产物。评论 `giscus.json` 的远端 origin 白名单验证属于 Preview 部署流程，非仓库离线检查。
