# 导入导出、版本历史与回收站

[首页](../README.md) / [文档中心](README.md) / 产品与使用

你想拿回昨天的 Pi Agent 笔记。先看要找回的是文字、整页，还是整个工作区。

| 遇到的情况 | 从哪里恢复 | 恢复后的结果 |
| --- | --- | --- |
| 页面还在，误删了一段日志 | [历史对比](navigation-and-history.md#历史版本对比与恢复) | 只想找回一段时先对照旧稿。确认恢复整版会把旧标题与正文写成新修订 |
| 页面或收集卡片不见了 | [对应的回收站](#回收站边界) | 还原原对象。页面会回到根层级 |
| 想在另一个工作区继续写 | [导出再导入 ZIP](#离线导入与导出) | 导入创建新页面与新 ID，同名页面保留 |
| 要恢复账号、全部修订和私有文件 | [停写联合备份与空目标恢复](operations.md#联合备份与空目标恢复) | 数据库与对象存储一起恢复，另行保管的加密主密钥也要放回 |

只有本机有的未同步文字，先回原设备找[本机草稿](document-save.md)。服务器导出包里没有它。

## 离线导入与导出

导入采用「先预检、再按摘要确认」两步流程，避免误导入或覆盖内容；如果确认中途断网，则用同一个 `operationId` 查结果，不重新发起导入。

| 方法与路径 | 用途 | 行为与结果 |
| --- | --- | --- |
| `POST /api/v1/exchange/imports/preview` | 预检导入文件 | multipart `files`，接受多份 Markdown/HTML 或一个 ZIP；返回 `digest`、`documents`、`assetCount` 和 `warnings`。这一步不写库、不上传附件，也不访问任何远程 URL |
| `POST /api/v1/exchange/imports/confirm` | 确认导入 | 重新提交相同的 `files`、预览得到的 `digest` 和新建 UUID `operationId`；成功返回 HTTP 201 与操作回执，摘要不一致返回 `409` |
| `GET /api/v1/exchange/imports/{operationId}` | 断线后核实结果 | 查询 `uploading` / `failed` / `completed` 状态、已确认资源 ID、新建页面列表和告警；网络中断时先查此接口，避免重复导入 |
| `POST /api/v1/exchange/exports` | 导出工作区归档 | 请求体 `{documentIds, includeDescendants}`（须显式给出非空选择）；输出 `application/zip` 二进制流，错误时返回标准 JSON |

### 点了导入，网络断了

用本次 `operationId` 查操作回执。看到 `completed` 就按页面列表打开新文章。看到 `uploading` 时保留原文件和操作号，先核实进度。若为 `failed`，先检查失败原因和已确认的附件清单。页面写入可以一起回滚，已经传到对象存储的文件会保留，不能据此认定整批导入成功。处理中或失败的操作都不要自动重跑。详见[导入事务边界](../backend/docs/features/exchange.md)。

### 格式支持、归档结构与限额

- **Markdown 与目录 ZIP**：按相对路径稳定排序，自动把目录转为父页面；本地页面链接重映射为本批新 ID，只上传实际被引用的本地附件。外部图片按文本降级并给出告警，不抓取外链。
- **HTML 导入**：解析标题并记录外部资源声明，原始 UTF-8 字节直接存为私有 `text/html` 附件并生成原生 `htmlEmbed` 块（默认 `externalResources: false`），预览不执行脚本。
- **无损归档（ZIP）**：导出包内含 `manifest.json`（完整版本化原生 JSON、层级树、标签和手工附件列表）、`README.md`、`warnings.json`、`documents/<id>.md` 和 `assets/<id>/<filename>`。重新导入工作区归档时会核验所有资源长度与 SHA-256，并在单事务内恢复正文、内部块链接和手工附件绑定。导出包只反映所选页面的当前已保存快照，不是运行时全量备份，不包含历史版本、账号会话或本地未提交草稿。
- **容量与条目上限**：导入原始文件累计 ≤ 6 MiB（multipart 请求 ≤ 8 MiB），ZIP 解压累计 ≤ 64 MiB，单批最多 100 篇新页面、100 个实际引用资源、300 个 ZIP 条目；导出原始总量与最终 ZIP ≤ 20 MiB，含后代超过 100 篇时直接拒绝而不截断。启用附件模块（`backend.asset.enabled=true`）时才会注册交换接口。

## 不可变版本历史

**手工检查点只标记当前已保存的修订。** 同一修订重复标记会返回第一次的记录。保存正文、移入回收站、还原页面和恢复历史内容会产生新修订。用[从第 10 版找回第 8 版](document-save.md#版本选错了怎么退回去)的例子可以对照这两个操作。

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

**还原页面时也要有空位。** 每个账号最多有 10,000 篇活动文档。比如已有 9,999 篇时，同时还原两篇只会成功一篇。另一篇仍留在回收站，修订号和历史不变。腾出空位后，可以按原修订号重试。若页面已被其他设备还原，请刷新回收站和[页面树](../backend/docs/features/document-tree.md)。

如需做整库停写备份或向空目标恢复完整数据，请按运维流程执行，见[生产运维手册](operations.md)与[离线导入与导出](../backend/docs/features/exchange.md)。
