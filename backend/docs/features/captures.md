# 收集箱与收集模块

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明 `capture` 模块的数据模型、网页快照抓取、后台 AI 理解、轻追记及转正为知识文档的现行设计。完整 HTTP 契约见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)，数据库基线见 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。

`capture` 模块管理原始文字、网页链接、摘录、私有图片与附件引用，以及派生的网页正文快照、私有封面图缓存、后台 AI 理解摘要、双源标签（`user` / `ai`）与时间线轻追记，并支持一步转正为知识库 `schemaVersion=4` 页面。所有 HTTP 接口通过 `CurrentActor` 从可信 opaque Bearer 会话推导归属账号，统一返回 `{code, desc, data}` 与 `Cache-Control: no-store`，不暴露 `ownerId`、对象键、内部请求指纹或签名地址。账号级写并发通过 `OwnerLockApi.lockOwner("capture", ownerId)` 事务级咨询锁串行。

## 数据模型（8 张表）

收集模块全部 8 张核心表（含 `capture_enrichments.basis` 字段）及 `pg_trgm` 检索索引均已归并内置于 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)（不触碰 `agent` 模块的 `agent_capture_grants`）：

| 表名 | 职责 | 关键字段与索引 |
| --- | --- | --- |
| `public.captures` | 收集卡片主表 | `kind`（`note`/`link`/`quote`/`image`）、不可变 `raw_text`/`source_url`/`source_hostname`、用户 `title`、`pinned`、`archived`、`revision`、`trashed_at`；含活跃流 `(owner_id, archived, pinned DESC, created_at DESC, id DESC)`、回收站、重复 URL、`kind` 及 `pg_trgm` 索引 |
| `public.capture_assets` | 卡片附件及真实图片尺寸 | `(capture_id, asset_id)` 主键、`position`（`0..19`）有序约束，创建时由 `AssetApi.read` + `ImageInspector` 解码真实像素 `width`/`height` |
| `public.capture_snapshots` | 网页元信息、主文 Markdown 快照与封面图任务 | `status`（`pending`/`ready`/`failed`）、`origin`（`server`/`extension`）、`title`/`description`/`site_name`/`author`、`cover_asset_id`/`cover_width`/`cover_height`、`readable_markdown`（≤ 120,000 字符）、`attempts`/租约与重试调度字段及 `pg_trgm` 索引 |
| `public.capture_enrichments` | 后台 AI 理解结果与任务 | `status`（`pending`/`ready`/`skipped`/`failed`）、`summary`、`image_caption`、`model_name`、`basis`、`error_code`、`attempts`/租约与重试调度字段及 `pg_trgm` 索引 |
| `public.capture_tags` | 账号级标签词表 | `owner_id` 作用域内 `lower(name)` 忽略大小写唯一，禁止空白与控制字符，最长 50 码点；含 `pg_trgm` 索引 |
| `public.capture_tag_links` | 卡片与标签多对多关联 | `(owner_id, capture_id, tag_id)` 主键，显式区分 `origin`（`user` / `ai`） |
| `public.capture_entries` | 时间线轻追记 | `(owner_id, capture_id, created_at ASC, id ASC)` 有序时间线，`body` `1..10,000` 码点；含 `pg_trgm` 索引 |
| `public.capture_creation_receipts` | 幂等创建回执 | `(owner_id, client_operation_id)` 主键与 SHA-256 `request_hash` 指纹，阻止重放篡改输入 |

`ArchitectureTest` 强制约束 `capture` 模块的 MyBatis SQL 仅访问 `captures` 及 `capture_*` 表，不直接查询 `knowledge`、`asset` 或 `agent` 内部表。

## 公开 HTTP 接口

详细字段与错误码见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)：

| 接口 | 说明 | 状态与核心行为 |
| --- | --- | --- |
| `POST /api/v1/captures` | 幂等创建收集卡片 | 201 + `Location`；校验附件归属与图片宽高，按需初始化 `capture_snapshots` 与 `capture_enrichments`；同 `clientOperationId` 同输入按回执定位原卡，返回当前详情，异输入返回 409 `operation_conflict` |
| `GET /api/v1/captures` | 列表查询或随机漫步 | 200；支持 `view`（`all`/`recent`/`pinned`/`archived`/`trashed`/`random`）、`kind`、`tag`、`q`（≤ 200）、`cursor`、`limit`（`1..50`，默认 24）；首页 `recent` 与 `all` 同样排除已归档和回收卡片，按 `created_at DESC, id DESC` 翻页，忽略置顶优先级。列表省略大段 `readableMarkdown`，`random` 不返回游标 |
| `GET /api/v1/captures/tags` | 活跃标签统计 | 200；返回当前账号未回收卡片的标签及计数（按计数降序，最多 200 项） |
| `GET /api/v1/captures/stats` | 视图数量统计 | 200；一次查询返回 `total`、`pinned`、`archived`、`trashed` 计数 |
| `GET /api/v1/captures/{id}` | 单卡完整详情 | 200；返回含 `snapshot.readableMarkdown`、`enrichment`、全部 `tags` 与按时间升序的 `entries` |
| `PATCH /api/v1/captures/{id}` | 局部即时更新 | 200；支持局部更新 `title`/`clearTitle`、`pinned`、`archived`，可选 `baseRevision` 做 CAS 校验（冲突返回 409 `revision_conflict`） |
| `POST /api/v1/captures/{id}/tags` | 添加用户标签 | 200；写入 `origin='user'` 关联；原为 `ai` 标签时原地升级为 `user` |
| `DELETE /api/v1/captures/{id}/tags/{name}` | 移除标签 | 200；忽略大小写移除指定标签关联（不区分 `user` 或 `ai`） |
| `POST /api/v1/captures/{id}/entries` | 新增轻追记 | 201；追加至追记时间线末尾并推进卡片 `revision` |
| `PATCH /api/v1/captures/{id}/entries/{entryId}` | 编辑轻追记 | 200；更新指定追记正文与 `updatedAt`，推进 `revision` |
| `DELETE /api/v1/captures/{id}/entries/{entryId}` | 删除轻追记 | 200；物理删除指定追记并推进 `revision` |
| `POST /api/v1/captures/{id}/trash` | 移入回收站 | 200；幂等设置 `trashed_at`，保留追记、标签与快照 |
| `POST /api/v1/captures/{id}/restore` | 从回收站恢复 | 200；清除 `trashed_at` 并恢复原星标与归档标志 |
| `DELETE /api/v1/captures/{id}` | 永久删除 | 200（`data: null`）；仅允许删除回收站中的卡片（否则 400），[仓储](../../capture/src/main/java/com/donts/backend/capture/infrastructure/persistence/MybatisCaptures.java)先清理附件关联、快照、理解结果、追记、标签关联与创建回执，再删除卡片 |
| `POST /api/v1/captures/{id}/refresh-snapshot` | 重新抓取网页快照 | 200；对非回收且含 `sourceUrl` 的卡片重置为 `pending` 并唤醒快照线程；存在未过期租约返回 409 `operation_conflict` |
| `POST /api/v1/captures/{id}/re-enrich` | 重新执行 AI 理解 | 200；重置 `capture_enrichments` 为 `pending` 并唤醒 AI 理解线程（存在未过期租约返回 409）；不改写 `user` 标签 |
| `POST /api/v1/captures/{id}/promote-document` | 一步转正为知识库页面 | 201 + `Location: /api/v1/documents/{documentId}`；可选 `clientOperationId`、`title`、`parentId`、`position` |

卡片主体 `Capture` 包含附件与标签。列表查询按当前页卡片 ID 批量汇总追记总数 `entryCount` 与末条追记 `latestEntry`（无追记时为 `0` 与 `null`）。详情、转文章与 AI 理解通过 `findOwnedWithEntries` 读取完整时间线 `CaptureWithEntries`（按 `createdAt ASC, id ASC` 排序）；编辑追记只更新正文与 `updatedAt`，保持原位置。

### 输入校验与分类规则

- `rawText` 最多 20,000 码点，`title` 最多 300 码点，`entry` 最多 10,000 码点，`sourceUrl` 最多 4,096 字符且仅接受无 userinfo 的 `http`/`https` 地址，`tags` 单次最多 20 个（单个 `1..50` 码点，禁止空白与控制符），`assetIds` 最多 20 个不重复 UUID。
- 创建卡片时通过 `AssetApi.requireOwned` 批量校验附件归属，缺失或越权返回 404；转文章时仍要求卡片附件全部存在，自动抓取的封面图缺失时跳过封面。
- 分类由 `Capture.create` 自动推导：提供 `sourceUrl`（或 `rawText` 本身为合法公开 URL）时，空白或与 URL 相同记为 `link`，附带摘录文字记为 `quote`；无 `sourceUrl` 且 `rawText` 空白但有附件记为 `image`；其余记为 `note`。
- `ImageInspector` 基于文件头魔数识别 PNG、JPEG、GIF、WebP、AVIF 并仅解析头部尺寸（单边 ≤ 16,384 px，总像素 ≤ 64,000,000），避免全图解压放大内存占用。

## 网页快照、SSRF 防护与封面转存

网页快照支持两条来源路径，由 [CaptureSnapshotService](../../capture/src/main/java/com/donts/backend/capture/application/snapshot/CaptureSnapshotService.java) 协调：

1. **浏览器扩展直传（`origin = 'extension'`）**：创建请求携带 `clientSnapshot` 且含非空 `readableMarkdown` 时，主文与元信息直接落库。无 `coverImageUrl` 时立即进入 `ready` 并在事务提交后唤醒 AI 理解；携带 `coverImageUrl` 时置为 `pending`，由后台按 SSRF 策略拉取封面并存入私有 S3（`AssetApi.upload`），完成后转为 `ready`。
2. **服务端安全抓取（`origin = 'server'`）**：未附带扩展正文时创建 `pending` 任务，后台拉取公开 HTML 后由 [JsoupReadableExtractor](../../capture/src/main/java/com/donts/backend/capture/infrastructure/web/JsoupReadableExtractor.java)（最大 DOM 深度 100、Readability 打分）抽取标题、描述、站点、作者、封面与正文 Markdown，再转存封面至私有 S3；封面下载失败降级为无封面，不阻塞正文进入 `ready`。

服务端对两条路径统一执行正文质量判定 `CaptureSnapshot.hasReadableContent()`，过滤导航链接、目录与短计数噪声；正文质量不足的快照作为书签呈现，详情仍保留抽取 Markdown 供查阅。

网络传输由 [PublicWebTarget](../../capture/src/main/java/com/donts/backend/capture/domain/snapshot/model/PublicWebTarget.java)、[SafeWebFetcher](../../capture/src/main/java/com/donts/backend/capture/infrastructure/web/SafeWebFetcher.java) 与 [ApachePinnedTransport](../../capture/src/main/java/com/donts/backend/capture/infrastructure/web/ApachePinnedTransport.java) 共同执行：

- 仅允许 HTTP(80) 与 HTTPS(443)，拒绝 userinfo、本地/保留域名后缀（`.localhost`/`.local`/`.internal`/`.invalid`）、非规范数字 IPv4、IPv6 zone 及私网/回环/链路本地/保留网段；创建时剥离 `#fragment`。
- 每跳独立解析 DNS 并核验全部返回 IP 均为公网地址，向 `ApachePinnedTransport` 注入自定义 `DnsResolver` 钉住已核验 IP，同时保持原 `Host`、SNI 与 TLS 证书校验；显式 `Proxy.NO_PROXY`，禁自动重定向、认证与内容压缩，最多跟随 5 次重定向，全链路绝对超时 15 秒。
- HTML 仅接受 `text/html` / `application/xhtml+xml` 且 ≤ 2 MiB，封面图仅接受光栅图片 MIME 且 ≤ 3 MiB；超时与 5xx 退避重试，安全拒绝或不可解析记录固定 `error_code` 并置 `failed`，不改动原卡 `rawText`、`sourceUrl` 或 `revision`。

## 后台 AI 理解与 `CaptureAiEnricher` SPI

`capture` 模块不依赖 `agent` 模块，在 [CaptureAiEnricher](../../capture/src/main/java/com/donts/backend/capture/api/CaptureAiEnricher.java) 定义可选 SPI，由 [CaptureEnrichmentService](../../capture/src/main/java/com/donts/backend/capture/application/enrichment/CaptureEnrichmentService.java) 通过 `ObjectProvider<CaptureAiEnricher>` 可选注入：

- 下游 `agent` 模块的 [AgentCaptureAiEnricher](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/capture/AgentCaptureAiEnricher.java) 读取当前账号默认模型与加密凭据，在 45 秒超时与低采样温度下输出严格 JSON（`summary`、`imageCaption` 含图片 OCR 与描述、最多 5 个 `tags`），模型不支持视觉时自动降级为纯文本理解（纯图片且无文本返回 `vision_unsupported`）。
- 缺少 SPI 或账号未配置可用模型时直接标为 `skipped`，不阻塞收集流程。
- 输入受严格预算限制：`snapshotMarkdown` 在服务层裁剪至 32,000 字符，最多附带 4 张经 `ImageInspector` 校验且单张 ≤ 3 MiB 的图片样本，同时传入账号高频已有标签（最多 50 个）便于复用。
- 结果由 [EnrichmentOutcomeRecorder](../../capture/src/main/java/com/donts/backend/capture/application/enrichment/EnrichmentOutcomeRecorder.java) 在单一短事务内提交：校验租约后仅替换 `origin = 'ai'` 的标签关联（单卡最多 8 个去重 AI 标签），绝不改动 `origin = 'user'` 标签、原文、追记或快照。
- 生成摘要时仅将通过正文质量判定的快照作为网页正文，站点简介单独传入。[V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 的 `capture_enrichments.basis` 记录成功尝试的材料依据；缺少充分材料时记为 `skipped` / `insufficient_material`。列表、详情、Agent 上下文与搜索仅展示具有明确来源依据的链接摘要。

## 后台任务并发与隔离边界

后台消费遵循 [并发与虚拟线程规范](../coding-conventions.md#84-并发与虚拟线程)，由两个独立虚拟线程执行器驱动（默认开启，可通过 `backend.capture.workers.enabled=false` 关闭）：

- [CaptureSnapshotRunner](../../capture/src/main/java/com/donts/backend/capture/infrastructure/worker/CaptureSnapshotRunner.java)（`capture-snapshot-jobs`）与 [CaptureEnrichmentRunner](../../capture/src/main/java/com/donts/backend/capture/infrastructure/worker/CaptureEnrichmentRunner.java)（`capture-enrichment-jobs`）均实现 `SmartLifecycle`，经 [InMemoryCaptureWorkerSignal](../../capture/src/main/java/com/donts/backend/capture/infrastructure/worker/InMemoryCaptureWorkerSignal.java) 在事务提交后即时唤醒，并以 10 秒兜底轮询（异常退避 2 秒）防漏单。
- **并发认领与租约**：`CaptureSnapshotMapper.claim` 通过 `FOR UPDATE OF s SKIP LOCKED` 认领任务并设 60 秒租约；`CaptureEnrichmentMapper.claim` 使用相同机制设 90 秒租约，且附带 `NOT EXISTS (... capture_snapshots s WHERE s.status = 'pending')` 门控，使 AI 理解自然等待网页快照完成后再执行。
- **短事务与事务外 I/O**：认领、重试调度与结果写回均在独立短事务内完成并核验 `lease_owner`，网页抓取、封面上传、图片读取与模型调用全部位于事务之外。
- **有限重试**：瞬时网络或理解异常最多尝试 3 次，退避等待 `attempts * 15` 秒，超限置为 `failed`。

## 一步转正、搜索与 Agent 契约

- **一步转正（[CaptureDocumentPromoter](../../capture/src/main/java/com/donts/backend/capture/application/CaptureDocumentPromoter.java)）**：在单一命令事务内加载卡片、快照与追记，批量校验私有附件与封面元数据后，按顺序拼装来源链接、封面 `AssetImageNode`、原文（`quote` 转为 `BlockquoteNode`，其余为 `ParagraphNode`）、达标快照主文（清洗伪造 `asset:<uuid>` 链接）或书签简介、附件节点及 `## 追记` 章节，构成原生 `schemaVersion=4` `DocumentContent`，通过 `KnowledgeApi.createFromSource` 创建知识文档，原收集卡片保持不变。超出原生正文预算时整笔失败，避免截断末尾的附件和追记。
- **操作号与回执**。转正先检查原卡归属和回收状态。知识库在账号锁内按卡片 ID、请求中的标题、父页面和位置核对文档创建回执。只有首次创建才转换正文并生成块 ID。卡片改名、快照更新或新增追记都不会让同一请求生成第二篇文章。换卡、改参数或复用普通文档创建的操作号会返回 409。省略操作号时没有重放保证。
- **带附件的收集创建**。已有回执时先比对输入，匹配则读取原卡当前详情，无需重新下载图片。未命中时在事务外准备附件，进入账号锁后再查一次回执并确认附件归属。
- **搜索投影**：列表 `q` 与全局搜索 [CaptureSearchAdapter](../../capture/src/main/java/com/donts/backend/capture/infrastructure/search/CaptureSearchAdapter.java) 均利用 V1 基线 `pg_trgm` 索引与转义字面 `LIKE ... ESCAPE '\'` 匹配，详情见 [知识与收集搜索](search.md)。
- **Agent 公共边界**：[CaptureAgentFacade](../../capture/src/main/java/com/donts/backend/capture/application/CaptureAgentFacade.java) 实现 `CaptureAgentApi`，仅允许 Agent 校验与幂等创建纯文字卡片（`createNote`），以及读取未回收卡片的只读富上下文快照，详情见 [Agent 运行边界](../agent-runtime.md)。

## 测试与验证入口

- **单元测试与契约回归**（`./mvnw -pl capture -am test` 或 `./mvnw test`）：
  - `CaptureCommandAndQueryFlowTest`：分类、图片尺寸解码、幂等创建与冲突、`view`/`kind`/`tag`/`q` 游标分页、随机视图、标签升级、追记 CRUD、回收/恢复/永久删除及一步转正文档结构。
  - `CaptureHttpTest`：MockMvc 覆盖全部收集接口路由、严格 JSON 校验、状态码、`Location` 头与禁止字段。
  - `CaptureEnrichmentFlowTest`：SPI 缺失降级 `skipped`、摘要/OCR/AI 标签写回、`user` 标签保护与失败重试。
  - `WebMetadataAndSnapshotFlowTest` & `JsoupReadableExtractorTest`：`PublicWebTarget` SSRF 防护、混合 DNS/私网重定向/5 跳限制、`ApachePinnedTransport` 回环传输、扩展直传与服务端抓取、封面转存。
  - `CaptureWorkerAndMapperSqlTest`：`SmartLifecycle` 虚拟线程 Runner 生命周期与 MyBatis 动态 SQL OGNL 绑定检查。
  - `CaptureSearchFlowTest`、`CaptureAgentApiTest`、`ImageInspectorTest`：全局搜索脱敏评分、Agent 富快照读与纯文字写、图片魔数与头部尺寸解析。
- **真实数据库与容器集成验收**（`./mvnw verify -Pintegration`）：
  - `CaptureIT` & `CaptureSnapshotIT`：基于独立 Testcontainers PostgreSQL/Redis/SeaweedFS 与打包 JAR，验证并发幂等、S3 图片解码与封面落盘、SSRF 拒绝、快照解锁 AI 理解、跨账号 404 隔离、全字段搜索及一步转正持久化，边界见 [测试说明](../testing.md)。
