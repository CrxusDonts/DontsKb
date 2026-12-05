# 个人博客

[首页](../README.md) / [文档中心](README.md) / 产品与使用

DontsKb 内置一套只读个人博客。写作和发布两条链路彼此隔离：平时在知识库里改文章始终保持私有；只有你打开预览核对并点击确认发布后，Java 后端才会冻结出一份独立的公开快照对外展示。

> [!NOTE]
> 公开博客拥有独立阅读视觉与静态资源（`backend/blog/frontend`），不套用工作区的 Native 液态玻璃外壳，也不接收任何应用登录凭据。

## 从文章到发布是怎么走通的

在知识库文章顶栏「更多」点击「发布到博客」可进入这篇文档的发布表单；从左侧栏底部进入「博客管理」（Web 地址 `/publishing`）可以集中维护站点资料、已发布文章列表和公开标签。

1. **生成发布资料**：第一次打开有正文的新文章准备发布时，客户端会自动调用账号默认模型，帮你草拟公开标题、摘要、URL slug 和最多 5 个标签（长文会采样开头、中段和结尾）。生成期间你可以照常编辑，已手改过的字段不会被覆盖；模型暂时不可用时直接手动填写即可。已有草稿会直接载入上次保存的内容。
2. **添加文章封面**：可通过文件选择器上传封面，Web 和 macOS 支持直接拖图或剪贴板粘贴（macOS 还支持粘贴 Finder 文件与本地路径，选图窗口支持 `⌘⇧G` 跳转），Android 支持选图或「粘贴图片」。支持 PNG、JPEG、WebP、GIF、AVIF，单张上限 6 MiB；只有新图上传确认完成后才会替换旧封面。
3. **预览与冻结发布**：检查资料、封面和允许读者下载的附件后，必须先打开隔离预览确认效果再点击发布。确认提交会绑定正文内容、基线修订、幂等操作 ID 与摘要值，防止重复提交或覆盖较新修改。文章首次发布后即冻结 slug，之后你在知识库里修改正文或移入回收站，公开版本不会跟着变；需要更新时再发布一次，不需要公开时可随时撤回单篇或整个站点。

## 阅读页、媒体隔离与缓存

公开站点挂载在 `/blog/{siteKey}`，提供首页、文章页、标签、归档、搜索、JSON Feed、RSS（`/feed.xml`）与 sitemap。

- **按快照授权媒体**：图片、图表预览和封面只按当前公开快照的独立清单 key 授权访问，不能拿私有 `assetId` 绕过读取；私有附件只有作者显式勾选后才开放下载。一旦更新版本或撤回文章，旧媒体链接立即失效。
- **后台预览隔离**：发布前预览由 Java 模板与独立脚本渲染，父窗口通过随机 nonce 与严格 origin 校验向 iframe 传递图片字节，确保预览 iframe 拿不到你的登录 Bearer。
- **嵌入式 HTML 作品与图表**：文章里的 `htmlEmbed` 作品随快照直接嵌在正文原位置，运行在独立隔离沙箱（`sandbox="allow-scripts"`、`no-referrer`）中，自动跟随博客当前的浅色或深色外观，右上角支持放大查看与手势缩放。Mermaid 图表支持缩放查看和底部展开复制源码。
- **Redis HTML 缓存**：为了减少热门文章重复渲染，公开阅读页配有独立的 Redis 缓存（全应用最多 20 页 LRU、单页上限 1 MiB、10 分钟过期），命中时直接吐出完整 HTML 不查数据库；发布、更新或撤回的事务提交后统一清空这 20 页缓存。预览、搜索、订阅、错误页和携带凭据的请求不进缓存。
- **离线与错误状态页**：404 和 503 采用内嵌样式与矢量图形的独立页面，适配深浅色和移动端，禁用 JS 也能阅读。Java 模板位于 `backend/blog/src/main/resources/templates/blog/error.html`；后端不可达时的离线兜底页源文件位于 [blog-error-page.ts](../apps/web/blog-error-page.ts)，修改后需执行 `node apps/web/scripts/sync-blog-errors.mjs` 同步 Caddyfile 并用 `--check` 核对一致。

## 静态资源构建与部署边界

博客前端的 CSS 与 JS 由 `backend/blog/frontend` 维护（详见[博客前端资源说明](../backend/blog/frontend/README.md)），仅在前端资源变动时执行 `corepack pnpm --filter @dontskb/blog build`，并在后端打包 Maven JAR 时一起打进 `static/blog-assets/`。日常发布文章直接从数据库读公开快照套模板，完全不需要启动 Node 或静态站构建器。

生产环境中，Cloudflare Workers（`dontskb-web`，见 [wrangler.jsonc](../apps/web/wrangler.jsonc)）把 `/blog*` 和 `/robots.txt` 流式代理至 Java 后端，并在边缘自动剥离用户凭据；自托管回退的 [Caddyfile](../apps/web/Caddyfile) 保持同样策略。部署时配置 `BACKEND_BLOG_PUBLIC_ORIGIN` 用于生成 canonical、RSS 与 sitemap 链接，配置 `BACKEND_BLOG_APP_ORIGINS` 列出可信的后台预览来源（不使用通配符）。后端接口细节见[独立博客发布](../backend/docs/features/publishing.md)与[生产运维手册](operations.md)。
