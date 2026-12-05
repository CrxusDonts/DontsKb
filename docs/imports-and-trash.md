# 导入导出、版本历史与回收站

[首页](../README.md) / [文档中心](README.md) / 产品与使用

> [!NOTE]
> 本文汇总工作区导入导出、不可变历史与回收站的跨端接口和使用边界。服务端锁策略、ZIP 校验细节与分页实现见[离线导入与导出](../backend/docs/features/exchange.md)、[文档版本历史](../backend/docs/features/document-history.md)和[回收站](../backend/docs/features/trash.md)。

这些接口均要求 opaque Bearer 登录，账号归属由服务端会话确定。Markdown、HTML 和 ZIP 都是交换格式；导入后，正式正文在服务端统一保存为 `schemaVersion: 4` 的原生结构，而且每次确认导入都会创建全新的页面、块 ID 和私有资源，不会覆盖已有同名文章。

## 离线导入与导出

导入采用「先预检、再按摘要确认」两步流程，避免误导入或覆盖内容；如果确认中途断网，则用同一个 `operationId` 查结果，不重新发起导入。

| 方法与路径 | 用途 | 行为与结果 |
| --- | --- | --- |
| `POST /api/v1/exchange/imports/preview` | 预检导入文件 | multipart `files`，接受多份 Markdown/HTML 或一个 ZIP；返回 `digest`、`documents`、`assetCount` 和 `warnings`。这一步不写库、不上传附件，也不访问任何远程 URL |
| `POST /api/v1/exchange/imports/confirm` | 正式原子导入 | 重新提交相同的 `files`、预览得到的 `digest` 和新建 UUID `operationId`；成功返回 HTTP 201 与操作回执，摘要不一致返回 `409` |
| `GET /api/v1/exchange/imports/{operationId}` | 断线后核实结果 | 查询 `uploading` / `failed` / `completed` 状态、已确认资源 ID、新建页面列表和告警；网络中断时先查此接口，避免重复导入 |
| `POST /api/v1/exchange/exports` | 导出工作区归档 | 请求体 `{documentIds, includeDescendants}`（须显式给出非空选择）；输出 `application/zip` 二进制流，错误时返回标准 JSON |

### 格式支持、归档结构与限额

- **Markdown 与目录 ZIP**：按相对路径稳定排序，自动把目录转为父页面；本地页面链接重映射为本批新 ID，只上传实际被引用的本地附件。外部图片按文本降级并给出告警，不抓取外链。
- **HTML 导入**：解析标题并记录外部资源声明，原始 UTF-8 字节直接存为私有 `text/html` 附件并生成原生 `htmlEmbed` 块（默认 `externalResources: false`），预览不执行脚本。
- **无损归档（ZIP）**：导出包内含 `manifest.json`（完整版本化原生 JSON、层级树、标签和手工附件列表）、`README.md`、`warnings.json`、`documents/<id>.md` 和 `assets/<id>/<filename>`。重新导入工作区归档时会核验所有资源长度与 SHA-256，并在单事务内恢复正文、内部块链接和手工附件绑定。导出包只反映所选页面的当前已保存快照，不是运行时全量备份，不包含历史版本、账号会话或本地未提交草稿。
- **容量与条目上限**：导入原始文件累计 ≤ 6 MiB（multipart 请求 ≤ 8 MiB），ZIP 解压累计 ≤ 64 MiB，单批最多 100 篇新页面、100 个实际引用资源、300 个 ZIP 条目；导出原始总量与最终 ZIP ≤ 20 MiB，含后代超过 100 篇时直接拒绝而不截断。启用附件模块（`backend.asset.enabled=true`）时才会注册交换接口。

## 不可变版本历史

文档每次保存、建检查点、移入回收站、恢复或回滚历史，都会推进递增的 `revision` 并追加一条不可变历史快照，已有快照永不改写。

| 方法与路径 | 用途 |
| --- | --- |
| `GET /api/v1/documents/{id}/versions` | 分页查看不可变历史修订列表 |
| `POST /api/v1/documents/{id}/versions` | 基于当前 `baseRevision` 创建手动检查点（支持可选摘要） |
| `GET /api/v1/documents/{id}/versions/{revision}` | 读取指定历史修订的完整只读快照 |
| `POST /api/v1/documents/{id}/versions/{revision}/restore` | 基于当前 `baseRevision` 恢复目标历史内容，生成一个新的当前修订（校验最新修订号，冲突返回 `409`） |

## 回收站边界

知识库文档和收集卡片使用各自的回收站。两者移入回收站时都会保留原始正文与附件资产，但清理规则不同：

| 对象 | 核心接口 | 行为与约束 |
| --- | --- | --- |
| 知识库文档 | `POST /api/v1/documents/{id}/trash`（带 `baseRevision`）<br>`GET /api/v1/trash?page=1&pageSize=20`<br>`POST /api/v1/trash/{id}/restore`（带 `baseRevision`） | 只软删除目标单篇文档，推进修订并写入历史；它的直接子页面会自动提升为根节点，不会级联删掉后代。列表在 `REPEATABLE_READ` 快照内返回 `{items, total, page, pageSize}`（按 `trashedAt` 倒序、`id` 升序）。恢复时文档回到根节点并推进新修订，此前提升的子页面保持为根。文档回收站不提供永久清空接口 |
| 收集卡片 | `POST /api/v1/captures/{id}/trash`<br>`POST /api/v1/captures/{id}/restore`<br>`DELETE /api/v1/captures/{id}` | 软删除保留正文、追记和原星标/归档状态；已在回收站中的卡片支持通过 `DELETE` 永久删除，详见[收集卡片 API](captures-api.md) |

如需做整库停写备份或向空目标恢复完整数据，请按运维流程执行，见[生产运维手册](operations.md)与[离线导入与导出](../backend/docs/features/exchange.md)。
