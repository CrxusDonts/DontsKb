# Java 收集卡片 API（v2）

[文档导航](README.md) · [后端收集契约](../backend/docs/contracts/capture-openapi.yaml) · [完整 OpenAPI](../packages/api-client/backend-openapi.yaml) · [收集箱](capture-cards.md)

所有收集 HTTP 接口均使用 opaque Bearer 鉴权，统一返回 `{code,desc,data}` 响应包装与 `Cache-Control: no-store`，服务端由当前可信会话推导归属账号，不接收客户端自报 `ownerId` 或旧版 `source` 字段。完整 Schema 与字段约束以 [backend 收集契约](../backend/docs/contracts/capture-openapi.yaml) 及生成后的 `@dontskb/api-client` 声明为准，不再保留旧版 `document-previews`、`url-preview`、`document-links` 或 `organizationState` 协议。

## 接口一览

| 接口 | 用途 | 关键参数与返回 |
| --- | --- | --- |
| `POST /api/v1/captures` | 幂等创建收集卡片 | 201 + `Location`；必填 `clientOperationId`，可选 `rawText`、`sourceUrl`、`title`、`entry`、`tags`（≤20）、`assetIds`（≤20）、`clientSnapshot`；同操作号同输入返回首次 `CaptureCreateResult`，异输入返回 409 `operation_conflict` |
| `GET /api/v1/captures` | 列表分页或随机漫步 | 200；Query 参数 `view`（`all` 缺省 / `pinned` / `archived` / `trashed` / `random`）、`kind`（`note` / `link` / `quote` / `image`）、`tag`、`q`（≤200）、`cursor`、`limit`（1..50，缺省 24）；返回 `CaptureListPage{items,nextCursor}`，`items` 省略 `readableMarkdown` |
| `GET /api/v1/captures/tags` | 活跃标签及计数 | 200；返回当前账号未回收卡片上的标签与数量列表（最多 200 项） |
| `GET /api/v1/captures/stats` | 各视图计数 | 200；返回 `{total,pinned,archived,trashed}` |
| `GET /api/v1/captures/{id}` | 单卡完整详情 | 200；返回 `CaptureDetail`（含 `snapshot.readableMarkdown`、`enrichment`、全部 `tags` 与按时间升序的 `entries`） |
| `PATCH /api/v1/captures/{id}` | 局部即时更新 | 200；支持 `title`/`clearTitle`、`pinned`、`archived` 与可选 `baseRevision`；提供 `baseRevision` 且不匹配时返回 409 `revision_conflict` |
| `POST /api/v1/captures/{id}/tags` | 添加用户标签 | 200；请求体 `{name}`，写入 `origin="user"`；若卡片上已有同名 `ai` 标签则就地升级为 `user` |
| `DELETE /api/v1/captures/{id}/tags/{name}` | 移除标签 | 200；忽略大小写移除指定标签关联（不论原为 `user` 还是 `ai`） |
| `POST /api/v1/captures/{id}/entries` | 新增轻追记 | 201；请求体 `{body}`（1..10,000 码点），返回更新后的 `CaptureDetail` |
| `PATCH /api/v1/captures/{id}/entries/{entryId}` | 编辑轻追记 | 200；请求体 `{body}`，返回更新后的 `CaptureDetail` |
| `DELETE /api/v1/captures/{id}/entries/{entryId}` | 删除轻追记 | 200；删除指定追记并返回更新后的 `CaptureDetail` |
| `POST /api/v1/captures/{id}/trash` | 移入回收站 | 200；无需请求体，返回 `CaptureDetail`（幂等） |
| `POST /api/v1/captures/{id}/restore` | 从回收站恢复 | 200；无需请求体，恢复原星标与归档状态，返回 `CaptureDetail` |
| `DELETE /api/v1/captures/{id}` | 永久删除 | 200（`data: null`）；仅对已在回收站中的卡片生效，非回收状态返回 400 |
| `POST /api/v1/captures/{id}/refresh-snapshot` | 重新抓取网页快照 | 200；对含 `sourceUrl` 的非回收卡片重置快照为 `pending` 并唤醒后台抓取；存在未过期租约时返回 409 `operation_conflict` |
| `POST /api/v1/captures/{id}/re-enrich` | 重新执行 AI 理解 | 200；对非回收卡片重置 `enrichment` 为 `pending` 并唤醒后台理解；存在未过期租约时返回 409 `operation_conflict`；绝不改写 `user` 标签 |
| `POST /api/v1/captures/{id}/promote-document` | 一步转正为知识库页面 | 201 + `Location: /api/v1/documents/{documentId}`；可选请求体 `{clientOperationId,title,parentId,position}`，返回 `{documentId,title}` |

## 快照、AI 理解与安全边界

- **快照状态（`snapshot`）**：无 `sourceUrl` 的卡片 `snapshot` 为 `null`；含 `sourceUrl` 时区分 `status`（`pending` / `ready` / `failed`）与 `origin`（`extension` / `server`）。浏览器扩展随 `POST /api/v1/captures` 提交 `clientSnapshot.readableMarkdown` 时，`origin` 记为 `extension`；若还附带 `coverImageUrl` 或未提供正文，则由服务端 SSRF 防护抓取器下载并转存封面图至私有 S3（返回 `coverAssetId`、`coverWidth`、`coverHeight`）。列表视图仅返回 `CaptureSnapshotSummary`（`hasReadableContent` 表示适合站内阅读），单卡详情返回含 `readableMarkdown` 的 `CaptureSnapshotDetail`。即使不适合站内阅读，详情仍保留提取文本供查看原始快照。
- **AI 理解状态（`enrichment`）**：每张卡片创建时默认排入 `pending` AI 理解任务并在任何挂起的网页快照结束后执行。`status` 为 `pending` / `ready` / `skipped` / `failed`。当后端未注入 `CaptureAiEnricher` SPI 或当前账号未启用默认模型时，收敛为 `skipped` 而不报错；材料不足时返回 `skipped` 和 `errorCode=insufficient_material`。成功结果携带 `summary`、`imageCaption`、`modelName` 和材料依据 `basis`（`page_text`、`page_description`、`user_content`、`image` 或 `web_lookup`），并原子替换 `origin="ai"` 标签。
- **跨模块公开边界**：外部全局搜索通过 `CaptureSearchApi` 检索主卡、标签、追记、快照与 AI 理解字段（返回 `sourceUrl` 剥离 query 与 fragment）；内置助手通过 `CaptureAgentApi` 创建纯文字卡片与读取卡片富上下文快照，受[Agent 协议](agent-runtime.md)审批约束。
