# 收集引擎 v2

[文档导航](../README.md) · [收集接口片段](../contracts/capture-openapi.yaml) · [V1 基线 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)

`capture` 模块保存原始文字、网页链接、摘录、私有图片/附件引用，以及派生的网页正文快照、私有封面图缓存、后台 AI 理解摘要、双源标签（`user` / `ai`）与 flomo 式时间线轻追记，并支持一步转正为知识库正式 `schemaVersion=4` 页面。所有 HTTP 接口由 `CurrentActor` 从可信 Bearer 会话推导归属账号，统一返回 `{code,desc,data}` 与 `Cache-Control: no-store`，绝不泄露 `ownerId`、对象键、内部请求指纹或签名地址。

## 数据模型（8 张表）

原 `V12__capture_engine_v2.sql`（已于 2026-11-22 并入 [V1 基线 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)）删除旧收集箱表结构后重建以下 8 张表（不触碰 `agent` 模块的 `agent_capture_grants`）：

| 表名 | 职责 | 关键字段与索引 |
| --- | --- | --- |
| `public.captures` | 收集卡片主表 | `kind`（`note`/`link`/`quote`/`image`）、不可变 `raw_text`/`source_url`/`source_hostname`、用户 `title`、`pinned`、`archived`、`revision`、`trashed_at`；含活跃流 `(owner_id, archived, pinned DESC, created_at DESC, id DESC)`、回收站、重复 URL、kind 及 `pg_trgm` 索引 |
| `public.capture_assets` | 卡片附件及真实图片尺寸 | `(capture_id, asset_id)` 主键、`position`（0..19）有序约束，创建时由 `AssetApi.read` + `ImageInspector` 解码真实像素 `width`/`height` |
| `public.capture_snapshots` | 网页元信息、主文 Markdown 快照与封面图任务 | `status`（`pending`/`ready`/`failed`）、`origin`（`server`/`extension`）、`title`/`description`/`site_name`/`author`、`cover_asset_id`/`cover_width`/`cover_height`、`readable_markdown`（≤120,000 字符）、`attempts`/租约与重试调度字段及 `pg_trgm` 索引 |
| `public.capture_enrichments` | 后台 AI 理解结果与任务 | `status`（`pending`/`ready`/`skipped`/`failed`）、`summary`、`image_caption`、`model_name`、`error_code`、`attempts`/租约与重试调度字段及 `pg_trgm` 索引 |
| `public.capture_tags` | 账号级标签词表 | `owner_id` 作用域内 `lower(name)` 大小写无关唯一，禁止空白与控制字符，最长 50 码点；含 `pg_trgm` 索引 |
| `public.capture_tag_links` | 卡片与标签多对多关联 | `(owner_id, capture_id, tag_id)` 主键，显式区分 `origin`（`user` / `ai`） |
| `public.capture_entries` | flomo 式时间线轻追记 | `(owner_id, capture_id, created_at ASC, id ASC)` 有序时间线，`body` 1..10,000 码点；含 `pg_trgm` 索引 |
| `public.capture_creation_receipts` | 幂等创建回执 | `(owner_id, client_operation_id)` 主键与 SHA-256 `request_hash` 指纹，防止重放篡改输入 |

`ArchitectureTest` 强制校验 `capture` 模块的 MyBatis SQL 仅访问 `captures` 及 `capture_*` 物理表，不直接访问 `knowledge`、`asset` 或 `agent` 内部表与实现。

## 公开 HTTP 接口

完整请求/响应约束见 [capture-openapi.yaml](../contracts/capture-openapi.yaml)：

| 接口 | 说明 | 状态与核心行为 |
| --- | --- | --- |
| `POST /api/v1/captures` | 幂等创建收集卡片 | 201 + `Location`；校验附件归属与图片宽高，按需初始化 `capture_snapshots` 与 `capture_enrichments`；同 `clientOperationId` + 同请求体返回首次回执，异输入返回 409 `operation_conflict` |
| `GET /api/v1/captures` | 列表查询或随机漫步 | 200；支持 `view`（`all`/`pinned`/`archived`/`trashed`/`random`）、`kind`、`tag`、`q`（≤200）、`cursor`、`limit`（1..50，缺省 24）；列表摘要省略大段 `readableMarkdown`，`random` 固定不返回游标 |
| `GET /api/v1/captures/tags` | 活跃标签统计 | 200；返回当前账号未回收卡片上的标签与计数（按计数降序，最多 200 项） |
| `GET /api/v1/captures/stats` | 视图数量统计 | 200；一次查询返回 `total`、`pinned`、`archived`、`trashed` 计数 |
| `GET /api/v1/captures/{id}` | 单卡完整详情 | 200；返回含 `snapshot.readableMarkdown`、`enrichment`、全部 `tags` 与按时间升序的 `entries` |
| `PATCH /api/v1/captures/{id}` | 局部即时更新 | 200；支持局部更新 `title`/`clearTitle`、`pinned`、`archived`，可选携带 `baseRevision` 做 CAS 校验（冲突返回 409 `revision_conflict`） |
| `POST /api/v1/captures/{id}/tags` | 添加用户标签 | 200；写入 `origin='user'` 关联；若原为 `ai` 标签则原地升级为 `user` |
| `DELETE /api/v1/captures/{id}/tags/{name}` | 移除标签 | 200；忽略大小写移除指定标签关联（无论 `user` 或 `ai`） |
| `POST /api/v1/captures/{id}/entries` | 新增轻追记 | 201；在追记时间线末尾追加记录并推进卡片 `revision` |
| `PATCH /api/v1/captures/{id}/entries/{entryId}` | 编辑轻追记 | 200；更新指定追记正文与 `updatedAt`，推进 `revision` |
| `DELETE /api/v1/captures/{id}/entries/{entryId}` | 删除轻追记 | 200；物理删除指定追记并推进 `revision` |
| `POST /api/v1/captures/{id}/trash` | 移入回收站 | 200；幂等设置 `trashed_at`，保留追记、标签与快照 |
| `POST /api/v1/captures/{id}/restore` | 从回收站恢复 | 200；清除 `trashed_at` 并恢复原星标与归档标志 |
| `DELETE /api/v1/captures/{id}` | 永久删除 | 200（`data: null`）；仅允许删除已在回收站中的卡片（否则 400），级联清理关联快照、理解、追记、标签与创建回执 |
| `POST /api/v1/captures/{id}/refresh-snapshot` | 重新抓取网页快照 | 200；对非回收且含 `sourceUrl` 的卡片重置为 `pending` 并唤醒快照线程；已有未过期租约返回 409 `operation_conflict` |
| `POST /api/v1/captures/{id}/re-enrich` | 重新执行 AI 理解 | 200；重置 `capture_enrichments` 为 `pending` 并唤醒 AI 理解线程（已有未过期租约返回 409）；绝不改写 `user` 标签 |
| `POST /api/v1/captures/{id}/promote-document` | 一步转正为知识库页面 | 201 + `Location: /api/v1/documents/{documentId}`；可选 `clientOperationId`、`title`、`parentId`、`position` |

卡片主体 `Capture` 包含附件和标签。列表按当前页的卡片 ID 批量读取追记总数 `entryCount` 和末条追记 `latestEntry`。没有追记时分别返回 `0` 和 `null`。详情、转文章与 AI 理解通过 `findOwnedWithEntries` 读取卡片和完整时间线 `CaptureWithEntries`，追记按 `createdAt` 升序、同一时刻按 `id` 升序。编辑追记只更新正文和 `updatedAt`，保留它在时间线中的位置。

### 输入校验与分类规则

- `rawText` 最多 20,000 码点，`title` 最多 300 码点，`entry` 最多 10,000 码点，`sourceUrl` 最多 4,096 字符且仅接受无 userinfo 的 `http`/`https` 地址，`tags` 单请求最多 20 个（单个 1..50 码点，禁止空白与控制符），`assetIds` 最多 20 个不重复 UUID。
- 创建卡片时，`AssetApi.requireOwned` 批量校验所选附件。有任一附件缺失或属于其他账号时返回 404。转文章时仍逐一要求卡片附件存在，自动抓取的封面缺失时跳过封面。
- 分类由 `Capture.create` 自动推导：若提供 `sourceUrl`（或 `rawText` 恰好为合法公开 URL），空白或与 URL 相同的输入记为 `link`，含额外摘录文字记为 `quote`；无 `sourceUrl` 且 `rawText` 空白且有附件记为 `image`，其余记为 `note`。
- `ImageInspector` 按文件头魔数识别 PNG、JPEG、GIF、WebP、AVIF 并仅解析头部像素宽高（单边 ≤16,384 px，总像素 ≤64,000,000），避免全图解压引发内存膨胀。

## 网页快照、SSRF 防护与封面转存

网页快照支持两条来源路径，均由 [CaptureSnapshotService](../../capture/src/main/java/com/donts/backend/capture/application/snapshot/CaptureSnapshotService.java) 协调：

1. **浏览器扩展直传（`origin = 'extension'`）**：创建请求附带 `clientSnapshot` 且含非空 `readableMarkdown` 时，主文和元信息直接入库。若未带 `coverImageUrl`，快照立即标记为 `ready` 并在事务提交后直接唤醒 AI 理解；若带 `coverImageUrl`，快照置为 `pending`，交由后台按 SSRF 策略下载封面并上传至私有 S3（`AssetApi.upload`），完成后转为 `ready`。
2. **服务端安全抓取（`origin = 'server'`）**：无扩展正文时创建 `pending` 任务，由后台抓取公开 HTML，[JsoupReadableExtractor](../../capture/src/main/java/com/donts/backend/capture/infrastructure/web/JsoupReadableExtractor.java) 以最大 DOM 深度 100、Readability 打分筛选正文容器并提取标题/描述/站点/作者/封面与主文 Markdown，随后下载封面图落盘私有 S3。封面下载失败仅降级为无封面，不影响主文与元信息进入 `ready`。

服务端对两种来源和已有快照使用同一个正文质量判定 `CaptureSnapshot.hasReadableContent()`。判定读取有界的抽取 Markdown，检查独立段落、列表说明和代码，降低导航、目录链接、图片链接和计数对结果的影响。抓取完成时 `ready` 表示快照已可用。正文质量不足的快照可作书签，详情仍保留抽取 Markdown 供查看。

网络传输由 [PublicWebTarget](../../capture/src/main/java/com/donts/backend/capture/domain/snapshot/model/PublicWebTarget.java)、[SafeWebFetcher](../../capture/src/main/java/com/donts/backend/capture/infrastructure/web/SafeWebFetcher.java) 与 [ApachePinnedTransport](../../capture/src/main/java/com/donts/backend/capture/infrastructure/web/ApachePinnedTransport.java) 执行：

- 仅允许 HTTP(80) 与 HTTPS(443)，拒绝 userinfo、本地/保留域名后缀（`.localhost`/`.local`/`.internal`/`.invalid`）、非规范数字 IPv4、IPv6 zone 及私网/回环/链路本地/保留网段；创建阶段去除 `#fragment`。
- 每跳独立解析 DNS 并校验全部返回地址均为公网 IP，向 `ApachePinnedTransport` 注入自定义 `DnsResolver` 钉住已校验 IP，同时保留原 `Host`、SNI 与 TLS 证书校验；显式 `Proxy.NO_PROXY`、禁用自动重定向/认证/内容压缩，最多跟随 5 次重定向，全链路绝对超时 15 秒。
- HTML 限制 `text/html` / `application/xhtml+xml` 且 ≤2 MiB，封面图仅接受光栅图片 MIME 且 ≤3 MiB；超时与 5xx 触发退避重试，安全策略拒绝或不可解析记录固定 `error_code` 并置 `failed`，不修改卡片 `rawText`、`sourceUrl` 或业务 `revision`。

## 后台 AI 理解与 `CaptureAiEnricher` SPI

`capture` 模块不依赖 `agent` 模块，而在 [CaptureAiEnricher](../../capture/src/main/java/com/donts/backend/capture/api/CaptureAiEnricher.java) 定义可选 SPI，由 [CaptureEnrichmentService](../../capture/src/main/java/com/donts/backend/capture/application/enrichment/CaptureEnrichmentService.java) 通过 `ObjectProvider<CaptureAiEnricher>` 可选注入：

- 下游 `agent` 模块的 [AgentCaptureAiEnricher](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/capture/AgentCaptureAiEnricher.java) 读取当前账号默认启用的个人模型配置与加密凭据，在 45 秒超时与低采样温度下输出严格 JSON（`summary`、`imageCaption` 含图片 OCR 与描述、最多 5 个 `tags`），并在模型不支持视觉输入时自动降级为纯文本理解（纯图片无文本则返回 `vision_unsupported`）。
- 缺失 SPI 实现或账号未配置可用模型时，`CaptureEnrichmentService` 直接将该任务标记为 `skipped`，绝不阻塞收集或报错。
- 组装输入时受严格预算约束：`snapshotMarkdown` 在服务层裁剪至 32,000 字符，最多附带 4 张经 `ImageInspector` 校验且单张 ≤3 MiB 的图片样本（`ImageSample` 防御性复制字节并在 `toString()` 中脱敏），同时附带账号高频已有标签词表（最多 50 个）供优先复用。
- 结果提交由 [EnrichmentOutcomeRecorder](../../capture/src/main/java/com/donts/backend/capture/application/enrichment/EnrichmentOutcomeRecorder.java) 在单一短事务内完成：`enrichments.complete` 原子校验租约后，调用 `captures.replaceAiTags` 仅替换 `origin = 'ai'` 的标签链接（单卡最多采纳 8 个去重 AI 标签），绝不删改 `origin = 'user'` 标签、原文、追记或快照。

## 后台任务并发与隔离边界

后台消费遵循[并发与虚拟线程规范](../coding-conventions.md#84-并发与虚拟线程)，由两个独立虚拟线程执行器驱动（可通过 `backend.capture.workers.enabled=false` 关闭，默认开启）：

- [CaptureSnapshotRunner](../../capture/src/main/java/com/donts/backend/capture/infrastructure/worker/CaptureSnapshotRunner.java)（线程名 `capture-snapshot-jobs`）与 [CaptureEnrichmentRunner](../../capture/src/main/java/com/donts/backend/capture/infrastructure/worker/CaptureEnrichmentRunner.java)（线程名 `capture-enrichment-jobs`）均实现 `SmartLifecycle`，通过 [InMemoryCaptureWorkerSignal](../../capture/src/main/java/com/donts/backend/capture/infrastructure/worker/InMemoryCaptureWorkerSignal.java) 在事务提交后即时唤醒，并以 10 秒兜底轮询（异常后 2 秒退避）防止漏单与重试滞留。
- **并发认领与租约隔离**：
  - `CaptureSnapshotMapper.claim` 使用 `FOR UPDATE OF s SKIP LOCKED` 认领任务，设置 `60` 秒租约（`lease_owner` + `lease_expires_at`）；`CaptureEnrichmentMapper.claim` 同样使用 `FOR UPDATE OF e SKIP LOCKED`，设置 `90` 秒租约，并附带 `NOT EXISTS (... capture_snapshots s WHERE s.status = 'pending')` 门控，确保 AI 理解自然等待网页快照完成后再执行。
  - **短事务与无事务外部 I/O**：认领、重试调度与结果写回均在独立短事务内完成并验证 `lease_owner`，网页 HTTP 抓取、私有封面 S3 上传、图片读取与 LLM 请求严格位于数据库事务之外，不占用数据库行锁或连接池。
  - **有限重试**：瞬时网络错误或理解异常最多尝试 3 次，退避等待 `attempts * 15` 秒，超限后进入 `failed`。

生成摘要时，仅把通过正文判定的快照作为网页正文输入，站点简介单独提供。V17 在理解结果中保存成功尝试所用的材料依据 `basis`。联网依据要求本轮模型实际获得有效来源内容。缺少材料时返回 `skipped/insufficient_material`。列表、详情、Agent 上下文和搜索仅使用有来源记录的链接摘要。打开旧收藏仍可查看原始输入、快照和追记，也可手动重新生成摘要。

## 一步转正、搜索与 Agent 契约

- **一步转正（[CaptureDocumentPromoter](../../capture/src/main/java/com/donts/backend/capture/application/CaptureDocumentPromoter.java)）**：在单一命令事务内加载卡片、快照与追记，批量校验私有附件与封面图元数据后，按顺序组装来源链接段落、封面图 `AssetImageNode`、原文（`quote` 类型转为 `BlockquoteNode`，其余为 `ParagraphNode`）、满足正文质量条件的快照主文（清洗伪造的 `asset:<uuid>` 内部链接）或书签简介、附件 `AssetImageNode`/`AttachmentNode` 及 `## 追记` 二级标题与逐条追记段落，封装为合法原生 `schemaVersion=4` `DocumentContent`，通过 `KnowledgeApi.createDocument` 幂等创建正式知识库页面。原始收集卡片保持不动。
- **搜索投影**：列表 `q` 与全局搜索 [CaptureSearchAdapter](../../capture/src/main/java/com/donts/backend/capture/infrastructure/search/CaptureSearchAdapter.java) 均使用 `pg_trgm` 索引与转义字面 `LIKE ... ESCAPE '\'` 匹配，覆盖主卡 `raw_text` / `title` / `source_hostname`、`capture_tags`、`capture_entries`、`capture_snapshots`（标题/描述/主文 Markdown）与 `capture_enrichments`（摘要/图片说明）。全局搜索按标题/网页标题 3、追记/标签/AI 摘要/图片说明 2、原文/描述/正文/站点 1 计分，详情见[基础搜索](search.md)。
- **Agent 公共边界**：[CaptureAgentFacade](../../capture/src/main/java/com/donts/backend/capture/application/CaptureAgentFacade.java) 实现 `CaptureAgentApi`，仅允许 Agent 校验与幂等创建纯文字卡片（`createNote`），或读取未回收卡片的只读富上下文快照（含 `summary`、`imageCaption`、`readableMarkdown`、`tags`、`entries` 及兼容 `note` 字段），详情见[Agent 运行](../agent-runtime.md)。

## 测试与验证入口

- **单元测试与契约回归**（`./mvnw -pl capture -am test` 或 `./mvnw test`）：
  - `CaptureCommandAndQueryFlowTest`：卡片分类、图片尺寸解码、幂等创建与冲突、`view`/`kind`/`tag`/`q` 游标分页、随机视图、标签升级、追记 CRUD、回收/恢复/永久删除及一步转正 `schemaVersion=4` 文档结构。
  - `CaptureHttpTest`：MockMvc 覆盖全部 v2 HTTP 路由、严格 JSON 校验、状态码、Location 头与禁止字段。
  - `CaptureEnrichmentFlowTest`：SPI 缺失降级 `skipped`、`CaptureAiEnricher` 摘要/OCR/AI 标签写回、`user` 标签保护与失败重试。
  - `WebMetadataAndSnapshotFlowTest` & `JsoupReadableExtractorTest`：`PublicWebTarget` SSRF 防护、混合 DNS/私网重定向/5 跳限制、`ApachePinnedTransport` 回环真实传输、扩展直传 vs 服务端抓取及封面私有转存。
  - `CaptureWorkerAndMapperSqlTest`：两个 `SmartLifecycle` 虚拟线程 Runner 唤醒/异常恢复/停止边界，以及 `CaptureMapper` / `CaptureSnapshotMapper` / `CaptureEnrichmentMapper` 全动态 SQL OGNL 绑定检查。
  - `CaptureSearchFlowTest`、`CaptureAgentApiTest`、`ImageInspectorTest`：全局搜索脱敏与评分、Agent 富快照读与纯文字写、多格式图片魔数与头部宽高解析。
- **真实数据库与容器集成验收**（`./mvnw verify -Pintegration`）：
  - `CaptureIT` & `CaptureSnapshotIT`：基于专用 Testcontainers PostgreSQL/Redis/SeaweedFS 与正式 JAR，验证并发幂等创建、S3 真实图片尺寸解码与私有封面落盘、SSRF 私网拒绝不改原卡、快照解锁 AI 理解、跨账号 404 隔离、全字段搜索及一步转正真实持久化，具体运行边界见[测试说明](../testing.md)。
