# 个人博客

[文档导航](README.md) · [运行与代理](operations.md) · [博客资源](../backend/blog/frontend/README.md)

Java 后端管理私有站点草稿、公开快照、文章发布和标签，并用模板返回完整博客页面与预览入口。正文继续读取数据库中公开版本的受控 HTML，不重新转换文章。每次发布/更新都需用户确认，已公开内容可以撤回；知识库的未发布草稿不会因为保存而公开。

## 工作区中的发布

从知识库文章选择「发布到博客」，直接进入这篇文章的发布表单。博客管理入口用于浏览文章列表、管理站点和标签，Web 地址为 `/publishing`。

新文章会先带入原文标题、从正文提取的摘要和独立的公开网址。首次打开有正文的新文章时，客户端会请求当前账号的默认 AI 模型整理公开标题、摘要、网址和标签。长文取开头、中段和结尾。生成期间可以继续编辑，返回的建议会保留这期间改过的字段。已有发布草稿会直接载入上次保存的资料，可按需点击「AI 整理」重新生成；已公开文章的网址固定。模型暂时不可用时也能手动填写并继续预览。

封面可从系统文件选择器添加。在 Web 或 macOS 上，也可把图片拖到封面区，或在封面区粘贴复制的图片。macOS 客户端还支持粘贴 Finder 文件和本地图片路径，选图窗口支持 `⌘⇧G` 跳转路径。在 Android 上，可选择图片或用「粘贴图片」读取剪贴板中的图片。每篇文章可选一张 PNG、JPEG、WebP、GIF 或 AVIF 图片，最大 6 MiB。更换封面时，上传成功后才替换原图。

检查发布资料、封面和允许下载的附件后，打开预览，再确认发布。AI 建议和草稿都保持私有，只有确认过的预览才会公开。

内容、基线修订、操作 ID 与 digest 绑定。来源变化、编辑冲突或待核实发布不能假装成功；未知结果先核实原请求，确认失败不会覆盖未保存文字。公开快照与后续知识文章修改分开，未再次确认发布的修改保持私有。

## 阅读、资源与隔离

站点位于 /blog/{siteKey}，包括文章、标签、归档、搜索、RSS 和 sitemap；公开网址、slug 与标签规则以 Java 契约和实际界面为准。私有附件只有经明确选择才作为公开下载；原始字节不可变，撤回后的读取由服务端授权和版本状态决定。

发布预览使用 Java 模板与正式阅读脚本，父窗口严格校验目标 origin、window 与随机 nonce，按既有桥传递所需图片字节；iframe 不取得应用 Bearer。预览能力和业务会话不是同一凭据，不能把应用凭据放进 URL 或传到博客页面。

确认发布提交后，页面直接读取新公开快照，不再等待构建队列。更新已有公开文章/站点或撤回时，公开指针与资源授权立即切换；撤回的文章和对应旧媒体不能继续读取，列表也按当前公开状态查询。知识库后续未确认发布的编辑仍然私有。

公开页面使用独立Redis缓存：全应用最多20页LRU，单页UTF-8最大1MiB，10分钟过期。命中直接返回完整HTML，不查数据库；没缓存才查数据库、套模板并存回Redis。发布、更新、文章/站点撤回事务提交后统一清空这20页，回滚不清理。预览、搜索、订阅、错误页和带凭据的直接请求不缓存；不改变登录会话或Redis全局淘汰策略。

404 和 503 使用与博客一致的独立状态页，适配移动端及深浅色，沿用已保存的博客主题。样式与图形内嵌，不依赖构建资源或网络字体；禁用 JavaScript 时仍可阅读提示和使用链接。503 提供保留当前地址的“重新加载”，404 引导返回站点，不暴露私有内容。两者保持原有 HTTP 状态与 `no-store`，并禁止搜索引擎收录错误页。

Java 状态页位于服务端 `blog/src/main/resources/templates/blog/error.html`。后端不可达时，开发代理与 Caddy 的离线兜底由 [blog-error-page.ts](../apps/web/blog-error-page.ts) 提供；修改该源文件后运行 `node apps/web/scripts/sync-blog-errors.mjs` 同步 Caddyfile 内的生成片段，并保持 Java 错误模板视觉一致。`node apps/web/scripts/sync-blog-errors.mjs --check` 与真实 Caddy 工具测试会检查生成片段的同步状态。此命令仅用于维护配置，运行时不增加 Node 进程。

## 可选生产部署

根客户端 Compose 只运行 Web/Caddy，显式配置容器可达的 Java 上游；Caddy 将博客页面、预览、订阅和资源请求转发给 Java，并去除应用 Authorization/Cookie。Java 数据服务、公开 origin、资源配置与维护在独立服务端管理。没有独立 reader、4321 端口或博客 Node 进程；本轮没有配置域名、切换生产或发布客户端产物。

博客 CSS/JS 由 `corepack pnpm --filter @dontskb/blog build` 使用 Vite 构建，仅在软件资源变化时执行；输出完整 manifest 和哈希资源。服务端 Maven 通过 `-Dblog.assets.directory=<资源输出绝对路径>` 将其打包到 JAR 的 `static/blog-assets/`。发布文章不会运行 Node、pnpm、Python 或 Astro，也不会重建其他文章。配置的 `BACKEND_BLOG_PUBLIC_ORIGIN` 用于 canonical、RSS、sitemap；`BACKEND_BLOG_APP_ORIGINS` 指定可承载预览的可信应用来源。

外部链接图标、阅读排版与发布交互继续复用现有组件、主题和 tokens；后端 API 只以 [Java OpenAPI](../packages/api-client/backend-openapi.yaml) 为准。当前实现已采用 Java 模板与命中不查库、写时失效的 Redis HTML 缓存替代旧整站静态构建方案。
