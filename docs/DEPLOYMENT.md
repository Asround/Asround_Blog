# Cloudflare Pages 部署

此仓库是 Astro 静态站点，正式部署目标为 Cloudflare Pages。

## 配置

在 Cloudflare Pages 项目连接本仓库后设置：

- Production branch：`master`
- Build command：`pnpm i && pnpm build`
- Build output directory：`dist`
- Node.js：符合 `package.json` 中 `engines.node`（>=22.23.4）

站点地址配置在 `astro.config.mjs` 的 `site`。正常部署无需内容同步环境变量、submodule 或部署适配器。

## 验证与发布

本地先运行 `pnpm test`（静态内容、Node 测试、字体与 SEO 检查）；再运行 `pnpm build && pnpm run test:prove` 完成正式构建和真实浏览器验证。Cloudflare Pages 按 `master` 分支的 Git 集成自动构建并发布 `dist/`。不要推送本地验证产物。

## 评论配置与回滚

评论使用 `src/config.ts` 中的 Giscus 配置（仓库 `Asround/Asround_Blog_Comments`、分类“文章评论”及对应公开 ID），正式评论站点由该仓库 `giscus.json` 的 origin 白名单决定。修改前先验证 Preview origin 已列入白名单。若评论异常，可将 `commentConfig.enable` 设为 `false` 并部署回滚；Giscus Discussions 数据不随站点代码回滚或删除。

## 回滚部署

Cloudflare Pages 控制台选择上一条成功部署执行 Rollback，或在代码仓库 revert 引入问题的提交后推送 `master`，触发 Git 集成重新构建。保留构建日志和提交号便于复核。
