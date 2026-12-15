# Giscus 评论

站点评论使用 `src/config.ts` 中的 Giscus 配置，评论数据保存在 `Asround/Asround_Blog_Comments` 仓库的 GitHub Discussions。

## 配置与验证

当前分类为“文章评论”；仓库公开 ID、分类 ID 均由 `src/config.ts` 维护。Giscus 官方仓库的 `giscus.json` origin 白名单必须包含正式站点，以及实际用于 Preview 的域名。修改白名单在 Preview 阶段验证，当前仓库的 Node 检查不代替线上授权验证。

运行 `pnpm test` 检查仓库测试；发布前运行 `pnpm build && pnpm run test:prove`，确认评论组件加载/错误/超时状态及站内导航。评论内容需真实浏览器和 GitHub 登录验证。

## 回滚

若评论初始化或白名单有误，将 `src/config.ts` 中的 `commentConfig.enable` 设为 `false` 并部署；需要恢复时回退该配置并确认 origin 白名单正确。关闭组件不会删除 Discussions、评论或用户草稿。相关站点样式在 `public/giscus.css`。
