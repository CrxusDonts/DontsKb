# 独立博客发布

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明个人博客草稿、不可变公开快照、媒体白名单与页面交付机制。公开接口定义见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)，原生正文规则见 [富文本正文](rich-content.md)。

博客功能位于独立 Maven 业务模块 `blog`（包前缀 `com.donts.backend.blog`）。管理接口使用 `/api/v1/publishing/**`（需 opaque Bearer 鉴权），公开接口使用 `/api/v1/public/blog/**`。模块仅通过 `KnowledgeApi` 读取文档公开快照、通过 `AssetApi` 读取附件元数据与字节，不访问知识或附件仓储实现，也不将私人页面编辑自动同步至公开站点。

## 草稿、预览与发布确认

发布表单可先调用 `POST /api/v1/publishing/metadata-suggestions`，以当前账号的 Bearer 会话提交 `{title, text}`（标题可空且 ≤ 200 UTF-16 码元，正文含可读文本且 ≤ 16,000 码元）。服务调用账号默认模型生成可编辑的 `{title, summary, slug, tags}`（最多 5 个标签）。该接口只返回建议，不修改草稿；默认模型不可用或调用失败时，前端允许直接手动填写。

正式发布流程如下：

1. **站点资料**：`GET/PUT /api/v1/publishing/site` 读取或以 CAS 方式保存完整站点资料（首次 `baseRevision` 为 0），包含 `siteKey`、名称、标语、身份说明、简介、版本化 About 正文、可选头像和外链。`siteKey` 作为稳定公开路由段，创建后不可修改。
2. **站点预览与确认**：`POST /api/v1/publishing/site/previews`（`{baseRevision}`）生成 10 分钟有效的站点预览快照；经 `POST /api/v1/publishing/publications`（`{previewId, operationId}`）明确确认后才更新公开站点，保存草稿不影响线上内容。
3. **文章草稿**：`GET /api/v1/publishing/sources/{id}` 查询源文档及现有发布草稿状态；`POST /api/v1/publishing/posts/drafts`（`{sourceDocumentId, baseRevision, metadata}`）保存公开标题、`slug`、摘要、公开标签、置顶、封面与显式下载资源清单（首次 `baseRevision` 为 0）。私人标签与公开标签独立保存，不自动对外继承私人标签。
4. **文章预览**：`POST /api/v1/publishing/previews`（`{postId, baseRevision, sourceRevision}`）生成可检查预览快照，返回独立预览数据、媒体清单、告警列表与用于鉴权预览的 HTML；`GET /api/v1/publishing/previews/{id}` 可重新读取尚未消费且未过期的预览。
5. **发布确认**：复用 `POST /api/v1/publishing/publications`。`operationId` 须为客户端生成的 UUID，同账号相同操作与输入重试返回原回执，复用至不同输入返回 409。确认时重新核验草稿修订、原文修订、站点修订与资源元数据，任一变化均要求重新预览。确认后，原文快照、标签、公开资料、HTML 投影与资源清单固化为不可变公开版本。

公开版本不从私人文档动态重建。私人文档重命名、编辑、移动或移入回收站不会影响已发布文章，作者仍可在发布管理列表撤回该文章。文章首次发布即冻结 `slug`；后续重新发布会创建新版本并原子切换当前指针，旧版本保留内部记录但不再对外开放。

## 撤回与站点关闭

- `POST /api/v1/publishing/posts/{id}/withdrawals`（`{baseRevision, operationId}`）撤回单篇文章；`POST /api/v1/publishing/site/withdrawals` 使用相同入参关闭整个站点，使公开站点、文章列表、详情、标签、归档、搜索、Feed、Sitemap 及媒体全部变为不可读。
- 站点关闭同时递增站点修订，所有旧预览自动失效。撤回操作校验归属、CAS 与幂等输入，不删除私人原文、历史发布版本或底层附件字节。
- 关闭后可重新编辑站点草稿、预览并发布。公开读取严格跟随站点与文章当前指针，绝不回退到旧版本；所有公开入口返回 `Cache-Control: no-store`。

## 匿名公开入口与媒体隔离

匿名 `GET` 路径统一挂载在 `/api/v1/public/blog/{siteKey}`：

- `/site`、`/posts`、`/posts/{slug}`、`/tags`、`/archive`、`/search`、`/feed` 返回统一 `ApiResponse`。列表接口返回 `PageResult`（`items`、`total`、`page`、`pageSize`），`page` 从 1 开始、`pageSize` 为 `1..100`，在 SQL 层完成筛选与分页；列表与搜索省略正文 HTML，详情返回完整投影；空搜索返回空页。
- `/feed.xml` 输出最新 50 篇 RSS；`/sitemap.xml` 输出索引，`/sitemap/{page}.xml` 每片 100 篇。XML 由安全配置的 JDK DOM 与 Transformer 构造，禁用外部实体与样式表。公开页面网址格式为 `/blog/{siteKey}/{slug}`。
- `/media/{versionId}/{key}` 仅按当前公开版本的独立媒体清单 key 放行（key 与私有 `assetId` 隔离），不暴露私有 `assetId`、签名 URL 或公开存储桶。当前版本切换、文章撤回或站点关闭后，旧媒体路径返回 404。

### 正文富媒体与 HTML 作品展示

- 正文图片、图表 PNG 预览、封面和头像按安全图片元数据白名单内联开放；普通附件、HTML 原文件与图表源文件的下载入口由 `metadata.downloadAssetIds` 显式授权控制。
- 每个 `htmlEmbed` 采用两级安全渲染策略：满足严格离线静态白名单（无脚本、无事件处理器、无危险协议/外链、无 `<foreignObject>` 或表单交互控件，且 UTF-8 ≤ 512 KiB）的纯静态 HTML/SVG 作品在发布投影时直接内联为 Declarative Shadow DOM（样式与暗色主题作用域隔离，矢量图自适配阅读宽度）；含脚本、交互或超限/历史快照作品则继续通过隔离 `iframe srcdoc` 渲染（独立沙箱来源，仅启用 `allow-scripts` 与 `no-referrer`，禁止外链与父页导航，前端单次挂载避免重挂清空）。两种形态均支持右上角放大查看、双指捏合、触控板缩放与拖拽平移。
- 公开博客对合法的受控可视化块（`dontskb-mindmap`、`dontskb-chart`、`dontskb-metrics`、`dontskb-timeline`、`dontskb-tabs`）直接展示渲染视图而不暴露“查看源码”，仅在语法异常时保留源码兜底；思维导图按节点规模自适应高度，并支持可读初始缩放、拖拽平移、缩放工具栏与全屏查看。Mermaid 图表底部仍保留展开源码与复制。
- 若 HTML 作品开启 `externalResources` 且静态声明外部资源，预览会输出 `html_external_resources_blocked` 告警提示作者内嵌资源；旧快照保留兼容告警 `html_download_only`。
- 媒体清单中 `downloadAllowed` 表示显式下载授权，`download` 表示 HTTP 是否强制附件下载，由 `MediaBinding` 阻止矛盾组合。
- 每份预览最多包含 100 个唯一资源（含正文引用、封面、头像与下载列表），通过一次 `AssetApi.requireOwned` 校验归属，缺失或他人资源返回 404。含 HTML 作品的正文投影上限为 8 MiB UTF-8（超限返回 413）。安全图片可 `inline`，其余媒体统一 `attachment`、`application/octet-stream`、`X-Content-Type-Options: nosniff` 与 `no-store`。二进制媒体与 XML 为 JSON `ApiResponse` 包装的明确例外。

## 内容投影、咨询锁与存储

- 权威内容保存在独立 JSON 快照中，HTML 为只读投影，通过 JDK DOM 与安全 Transformer 构造并转义字面内容，不执行输入 HTML，不请求外部链接。保留任务列表、表格合并格、提示块、折叠块、分栏、颜色、代码与排版属性；内部链接仅映射到当前账号已公开的文章，未公开目标降级为纯文本并记录告警；块锚点使用公开哈希，不泄露私有 `blockId`。
- 站点、文章草稿、预览、不可变版本、资源保留与幂等回执表均已纳入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。
- 所有发布写入（站点保存、文章草稿、发布确认、标签批量变更、撤回与关闭）在事务内先调用 `OwnerLockApi.lockOwner("blog", ownerId)` 获取账号级事务咨询锁（PostgreSQL `pg_advisory_xact_lock`）并核验账号存在性，不跨模块锁定 `identity_accounts` 物理表（见 [ADR 0015](../decisions/0015-architecture-hardening-and-single-track-agent.md)）。当前公开指针、不可变版本与媒体清单在同一事务提交，任一步失败整体回滚。

## 私有发布标签目录与批量变更

- `GET /api/v1/publishing/tags?q=&page=1&pageSize=50`：基于当前账号全部文章草稿 `metadata` 聚合 `slug` 并返回 `PageResult`（每项含稳定代表名 `name`、同 `slug` 全部名称 `names` 与草稿计数 `count`），筛选与分页均在 SQL 层完成。公开标签目录仍只读取已发布的公开快照。
- `POST /api/v1/publishing/tags/changes`（`{slug, replacement, posts: [{id, baseRevision}]}`）：明确选定 1 至 1000 篇草稿；`replacement` 与原 `slug` 相同表示改名，不同表示合并去重，显式 `null` 表示删除。在 `blog` 账号咨询锁下校验全部归属、修订与原标签存在性，并在单事务内推进全部草稿修订；任一项冲突或变化则整批回滚（外归属 404、修订或标签变化 409、重复文章 400）。该操作不修改已公开快照，既有预览因 CAS 失效。

## 公开页面交付与边缘代理

- **Java 渲染与 Redis LRU 缓存**：Java 后端直接基于已确认的公开快照与正文 HTML 渲染公开页面、分页、RSS 与 Sitemap，发布与撤回无需外部构建器。公开 HTML 复用 Redis/Redisson 独立缓存（全应用最多 20 页 LRU、10 分钟 TTL、单页 UTF-8 ≤ 1 MiB）；超过单页上限的文章直接由 Java 实时渲染。发布、更新、文章撤回与站点关闭在事务提交后先切换 Redis 共享版本，再清空页面。缓存键同时保留实例标记，隔离滚动发布中的不同静态资源。假设实例甲撤回文章，实例乙先前发起的渲染即使此时才写入缓存，也只能写到旧版本。版本读取失败时直接走数据库渲染。若提交后 Redis 不可用，其他实例在恢复后仍有读到旧缓存的风险，直至再次失效或条目过期。预览、搜索、JSON/XML、非 GET、错误响应及携带 `Authorization`/`Cookie` 的请求均不走缓存。
- **Cloudflare Workers 边缘代理与源站转发**：主生产前端托管于 Cloudflare Workers + Static Assets（`apps/web/worker/index.ts`），边缘 Worker 将 `/blog`、`/blog/*`、`/blog-preview`、`/blog-preview/*`、`/blog-assets/*` 与 `/robots.txt` 统一代理至上游源站（Caddy → Java 后端）：
  - 转发前强制剥离 `Authorization` 与 `Cookie` 请求头（`redirect: 'manual'`），防止工作区应用凭据进入公开博客路径；
  - 响应中剥离 `Set-Cookie` 并净化重定向 `Location` 头（拦截内网主机与不安全明文 HTTP 跳转）；
  - 上游返回 `502`/`503`/`504`/`530` 或连接失败时返回带对应站点首页链接的 `503` 错误页（`Cache-Control: no-store`）；`/robots.txt` 成功时附加 `Cache-Control: public, max-age=3600`。
- 公开搜索统一使用 `GET /api/v1/public/blog/{siteKey}/search`，返回 `ApiResponse<PageResult<...>>`。

## 单篇文章私密链接分享（`/s/{token}`）

单篇私密分享与个人博客站点完全解耦，无需配置博客站点、不进入博客列表或 RSS/Sitemap，默认禁止搜索引擎索引。

- **管理接口**（需可信 opaque Bearer 会话，表 `public.document_shares` 由 [V2__document_shares.sql](../../backend-app/src/main/resources/db/migration/V2__document_shares.sql) 增量创建，写入在 `OwnerLockApi.lockOwner("share", ownerId)` 下串行）：
  - `GET /api/v1/shares`：列出当前账号全部分享记录及源文档标题与活动状态（`documentActive`）。
  - `GET /api/v1/shares/documents/{documentId}`：查询单篇归属文档的分享状态（未分享时 `data: null`）。
  - `PUT /api/v1/shares/documents/{documentId}`：创建或更新分享开关与有效期策略（`expirationPolicy: keep | never | until`，支持 `baseRevision` CAS 乐观锁；已过期链接重新开启须显式更新有效期，回收站文档禁止重新开启但允许关闭）。
  - `POST /api/v1/shares/documents/{documentId}/rotate`：轮换 256-bit base64url 随机令牌，旧链接立即返回 404。
  - `DELETE /api/v1/shares/documents/{documentId}`：永久删除分享记录。
- **匿名只读访问与安全边界**：
  - `GET /s/{token}` 实时渲染源文档最新已保存版本（复用 `BlogRenderer` 与两级 HTML 作品渲染，内部文档链接降级为纯文本）；命中 `shareId:token:docRevision` 进程内有界 LRU 缓存，文档保存新版本自动刷新。
  - `GET /s/{token}/media/{mediaKey}` 仅放行正文引用的安全图片与图表预览（确定性派生 `mediaKey`，隔离私有 `assetId`），不开放普通附件匿名下载。
  - 独立模板（`blog/share.html`、`blog/share-error.html`）不含博客站点、登录或工作区入口；所有页面、媒体与 404/503 错误响应统一返回 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`X-Robots-Tag: noindex, nofollow` 与 `Referrer-Policy: no-referrer`。
  - Cloudflare Worker（`apps/web/worker/index.ts`）、Caddy（`apps/web/Caddyfile`）与 Vite 开发代理（`apps/web/blog-proxy.ts`）对 `/s` 与 `/s/*` 剥离 `Authorization`/`Cookie`/`Set-Cookie`，不在日志记录 token，并在上游不可用时返回独立 503 错误页；其中 Cloudflare Worker 将 `/s/{token}` 及 `/s/{token}/media/{mediaKey}` 改写为 `/api/v1/public/shares/{token}...` 回源，确保经由任意版本源站 Caddy `/api/*` 均可直达 `PublicShareController`。

## 验证入口

- [PublishingFlowTest](../../blog/src/test/java/com/donts/backend/blog/PublishingFlowTest.java)：使用真实业务服务与 DOM 渲染、Mockito 隔离外部依赖，覆盖预览、双修订校验、幂等回执、媒体清单键、私人修改隔离、撤回与权限边界。
- [DocumentShareServiceTest](../../blog/src/test/java/com/donts/backend/blog/DocumentShareServiceTest.java) 与 [PublicShareControllerTest](../../blog/src/test/java/com/donts/backend/blog/interfaces/http/PublicShareControllerTest.java)：验证分享生命周期、过期/轮换/回收站语义、媒体白名单与安全响应头。
- [PublishingIT](../../backend-app/src/test/java/com/donts/backend/integration/PublishingIT.java) 与 [DocumentShareIT](../../backend-app/src/test/java/com/donts/backend/integration/DocumentShareIT.java)：在独立 PostgreSQL / Redis / S3 与打包 JAR 环境中验证完整博客发布与单篇私密分享端到端链路。
