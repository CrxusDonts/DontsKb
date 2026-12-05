# 收集卡片 API

[首页](../README.md) / [文档中心](README.md) / 架构与公开契约

> [!NOTE]
> 完整字段与错误 Schema 以服务端 [openapi.yaml](../backend/backend-app/src/main/resources/static/openapi.yaml) 和生成的 `@dontskb/api-client` 为准；产品体验见[收集箱](capture-cards.md)，服务端抓取与理解管道见[收集模块实现](../backend/docs/features/captures.md)。

所有收集接口均使用 opaque Bearer 鉴权，统一返回 `{code, desc, data}` JSON 包装并附带 `Cache-Control: no-store`。归属账号由服务端从当前会话推导，不接收客户端自报 `ownerId`。

## 接口一览

| 接口 | 用途 | 关键参数与返回 |
| --- | --- | --- |
| `POST /api/v1/captures` | 幂等创建收集卡片 | 201 + `Location`；必填 `clientOperationId`，可选 `rawText`、`sourceUrl`、`title`、`entry`、`tags`（≤ 20）、`assetIds`（≤ 20）、`clientSnapshot`；同操作号同输入返回首次 `CaptureCreateResult`，异输入返回 `409 operation_conflict` |
| `GET /api/v1/captures` | 列表分页或随机漫步 | 200；Query：`view`（`all` 缺省 / `pinned` / `archived` / `trashed` / `random`）、`kind`（`note` / `link` / `quote` / `image`）、`tag`、`q`（≤ 200）、`cursor`、`limit`（`1..50`，缺省 `24`）；返回 `CaptureListPage{items, nextCursor}`，列表项省略 `readableMarkdown` 以减小载荷 |
| `GET /api/v1/captures/tags` | 活跃标签及计数 | 200；返回当前账号未回收卡片上的标签与数量列表（最多 200 项） |
| `GET /api/v1/captures/stats` | 各视图计数 | 200；返回 `{total, pinned, archived, trashed}` |
| `GET /api/v1/captures/{id}` | 单卡完整详情 | 200；返回 `CaptureDetail`（含 `snapshot.readableMarkdown`、`enrichment`、全部 `tags` 和按时间升序的 `entries`） |
| `PATCH /api/v1/captures/{id}` | 局部即时更新 | 200；支持 `title`/`clearTitle`、`pinned`、`archived` 与可选 `baseRevision`；传入 `baseRevision` 且与服务端不匹配时返回 `409 revision_conflict` |
| `POST /api/v1/captures/{id}/tags` | 添加用户标签 | 200；请求体 `{name}`，写入 `origin="user"`；若卡片已有同名 `ai` 标签则就地升级为 `user` |
| `DELETE /api/v1/captures/{id}/tags/{name}` | 移除标签 | 200；忽略大小写移除指定标签关联（不论原为 `user` 还是 `ai`） |
| `POST /api/v1/captures/{id}/entries` | 新增轻追记 | 201；请求体 `{body}`（`1..10,000` 码点），返回更新后的 `CaptureDetail` |
| `PATCH /api/v1/captures/{id}/entries/{entryId}` | 编辑轻追记 | 200；请求体 `{body}`，返回更新后的 `CaptureDetail` |
| `DELETE /api/v1/captures/{id}/entries/{entryId}` | 删除轻追记 | 200；删除指定追记并返回更新后的 `CaptureDetail` |
| `POST /api/v1/captures/{id}/trash` | 移入回收站 | 200；无需请求体，幂等返回 `CaptureDetail` |
| `POST /api/v1/captures/{id}/restore` | 从回收站恢复 | 200；无需请求体，恢复原星标与归档状态并返回 `CaptureDetail` |
| `DELETE /api/v1/captures/{id}` | 永久删除 | 200（`data: null`）；只对已在回收站里的卡片生效，活跃卡片直接调用返回 `400` |
| `POST /api/v1/captures/{id}/refresh-snapshot` | 重新抓取网页快照 | 200；对含 `sourceUrl` 的活跃卡片把快照重置为 `pending` 并唤醒后台抓取；已有未过期租约时返回 `409 operation_conflict` |
| `POST /api/v1/captures/{id}/re-enrich` | 重新执行 AI 理解 | 200；对活跃卡片把 `enrichment` 重置为 `pending` 并唤醒后台理解；已有未过期租约时返回 `409 operation_conflict`；绝不改写 `user` 标签 |
| `POST /api/v1/captures/{id}/promote-document` | 一步转正为知识库页面 | 201 + `Location: /api/v1/documents/{documentId}`；可选请求体 `{clientOperationId, title, parentId, position}`，返回 `{documentId, title}` |

## 快照、AI 理解与跨模块边界

- **网页快照（`snapshot`）**：不含 `sourceUrl` 的卡片 `snapshot` 为 `null`；带链接时区分 `status`（`pending` / `ready` / `failed`）和来源 `origin`（`extension` / `server`）。浏览器扩展在创建时可以直接附带当前页提取的 `clientSnapshot.readableMarkdown`（`origin` 记为 `extension`）；若还带有封面地址或未提供正文，则由服务端 SSRF 防护抓取器下载并把封面图转存到私有 S3（返回 `coverAssetId`、`coverWidth`、`coverHeight`）。列表接口只返回轻量 `CaptureSnapshotSummary`（含 `hasReadableContent`），完整 `readableMarkdown` 留在单卡详情接口按需加载。
- **后台 AI 理解（`enrichment`）**：新卡片默认排队等待 AI 理解，并在挂起的网页快照完成后执行，状态为 `pending` / `ready` / `skipped` / `failed`。如果后端未注册 `CaptureAiEnricher` SPI 或当前账号还没配默认模型，任务会直接落为 `skipped` 而不报错；材料不足时同样返回 `skipped`（`errorCode=insufficient_material`）。理解成功后返回 `summary`、`imageCaption`、`modelName` 和依据来源 `basis`（`page_text`、`page_description`、`user_content`、`image` 或 `web_lookup`），并原子替换 `origin="ai"` 标签，绝不覆盖用户手动打的标签。
- **跨模块公开边界**：全局搜索经 `CaptureSearchApi` 检索主卡、标签、追记、快照与 AI 理解字段（返回 `sourceUrl` 时剥离 query 与 fragment）；内置助手经 `CaptureAgentApi` 创建文字卡片并读取卡片上下文快照，写入同样受[个人 Agent 运行与跨端协议](agent-runtime.md)审批边界约束。
