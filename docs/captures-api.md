# 收集卡片 API

[文档导航](README.md) · [生成的 OpenAPI](../packages/api-client/openapi.json)

收集卡片保存原始输入、来源、用户标题、备注和附件引用，独立于正式页面。所有接口使用访问 JWT 的 Bearer 授权，并按当前用户及工作区隔离。网络抓取和预览执行器属于后续任务；当前 link 创建会原子地保存待处理预览任务，`pending` 表示卡片已保存、预览尚未完成。

| 接口 | 行为 |
| --- | --- |
| `POST /api/v1/captures` | 创建为 201，相同操作重放为 200 |
| `GET /api/v1/captures` | 按创建时间和 ID 降序分页 |
| `GET /api/v1/captures/:id` | 返回完整输入、预览元数据、附件 ID 和修订 |
| `PATCH /api/v1/captures/:id` | 使用 `baseRevision` 修改 `userTitle` 或 `note` |
| `POST /api/v1/captures/:id/trash` | 使用 `baseRevision` 放入回收站 |
| `POST /api/v1/captures/:id/restore` | 使用 `baseRevision` 恢复 |

创建必填 `clientOperationId`（UUID）、`rawText`、`source`（`web`、`cli` 或 `extension`）；可选 `sourceUrl`、`userTitle`、`note`、`assetIds` 和 `browserPreview: { title?, description?, siteName? }`。至少提供非空正文、来源 URL 或附件。独立 HTTP(S) URL 分类为 link；带来源 URL 的文字分类为 quote；只有附件的输入分类为 image；其他输入为 note。

长度按 Unicode 码点验证：`rawText` 最多 20,000，`note` 10,000，`userTitle` 和预览标题 300，预览描述 2,000，站点名称 200，URL 4,096。最多 20 个附件 ID，必须属于当前工作区且处于 active 状态。URL 必须为 HTTP(S)，不能含凭据。未知字段和 NUL 字符被拒绝。原始文字原样保留；标题、备注及浏览器预览文字去除两端空白，空字符串保存为 null。

创建回执为 `{ captureId, revision, previewStatus, duplicateUrl, webPath }`。初始 `revision=1`，link 为 `pending`，其他类型为 `ready`，`webPath=/captures/{captureId}`。`duplicateUrl` 在创建事务中判断：相同用户和工作区内是否存在来源 URL 完全相同的正常卡片；它仅作提示，同 URL 仍可再次收藏。

规范化请求按固定字段顺序计算 SHA-256，附件 ID 去重并排序；省略的可选字段采用固定空值。同一工作区、用户和 `clientOperationId` 的相同请求始终返回数据库保存的原始创建回执，包括后续已编辑、回收或预览状态改变的卡片。不同内容复用操作 ID 返回 409 `CAPTURE_OPERATION_CONFLICT`。修改、回收与恢复的回执反映新修订和当前预览状态，同时保留创建时的重复 URL 提示。

列表支持 `trashed`（默认 false）、`kind`、`source`、`query`、`cursor`、`limit`（默认 20，最大 50）。`query` 最多 200 码点，仅去除两端空白，保留原始中文标点和 Unicode 字符，对标题、预览标题、备注及原始文字做不区分大小写的字面子串匹配；这不是正式全局搜索接口。返回 `{ items, nextCursor }`，游标绑定用户、工作区及全部筛选条件，修改筛选后须从第一页开始，否则返回 400。详情和列表均不公开请求散列或保存的内部回执。

修改至少传入标题或备注，可用 null 清空。所有变更使用 SQL CAS：仅当前修订匹配时写入并加一；过期修订返回 409 `CAPTURE_REVISION_CONFLICT`。回收和恢复保留附件关系及预览任务，不删除内容。未知或他人卡片均返回 404 `CAPTURE_NOT_FOUND`；附件不可用返回 404 `ASSET_NOT_FOUND`；无会话返回 401。错误采用 `application/problem+json`。
