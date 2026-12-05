# 文档读取与原子编辑 API

[首页](../README.md) / [文档中心](README.md) / 架构与公开契约

> [!NOTE]
> 本文面向 Web、Flutter、CLI 与外部集成，快速说明如何有界读取正文以及按「预览 → 核对 → 提交」流程局部改文章。服务端校验规则、幂等表设计与集成测试见[对外内容操作](../backend/docs/features/content-operations.md)；完整字段以 [openapi.yaml](../backend/backend-app/src/main/resources/static/openapi.yaml) 及生成的 `@dontskb/api-client`（`BackendComponents`）为准。

这一组接口全部使用 opaque Bearer 鉴权，并返回统一的 `{code, desc, data}` JSON 包装，账号归属由当前有效会话决定。服务端权威正文格式固定为 `{schemaVersion: 4, editor: ...}`；Markdown 只作为交换视图，不能用来无损替代整篇原生结构。

## 核心端点

| 方法与路径 | 用途 | 关键参数与返回 |
| --- | --- | --- |
| `GET /api/v1/documents/{id}` | 无损读取整篇文档 | 返回文档元数据、当前 `revision` 和完整的 `schemaVersion: 4` 原生正文 |
| `GET /api/v1/documents/{id}/content` | 有界分页读取正文 | Query：`view`（`text` 缺省 / `markdown` / `outline`）、可选 `blockId` 限定子树、`limit`（`256..64000` UTF-16 单元，默认 `12000`）、`cursor`。续页时只传 `cursor` 即可；游标绑定原修订，若文档已变更则返回 `409 revision_conflict` |
| `GET /api/v1/documents/{id}/blocks/{blockId}` | 精确读取单个原生块 | 返回完整未截断的原生节点、直接 `parentBlockId` 和快照 `revision`，适合局部编辑前核对属性与 marks |
| `POST /api/v1/documents/{id}/edits/preview` | 无副作用预览编辑计划 | 提交 `ContentEditPlan`（`operationId`、`baseRevision`、可选 `title`、`operations`）；返回 64 位小写 SHA-256 `digest`、`resultHash`、最多 200 个 `changedBlockIds`、`changedBlockCount`、`truncated` 和 `warnings`，不修改文章或历史 |
| `POST /api/v1/documents/{id}/edits/commit` | 原子提交已预览计划 | 提交 `{plan, digest}`；服务端重新校验账号、活动文档、最新修订号（避免覆盖并发修改）、`digest`、原生结构与资源归属，在单事务里推进 1 个修订并保存历史、投影与幂等回执 |

## 语义编辑操作（`ContentEditPlan`）

单份计划最多包含 100 项 `operations`（只在修改 `title` 时允许空数组），单次 HTTP 请求上限 8 MiB，累计原生节点上限 50,000、文字上限 1,048,576 UTF-16 单元。CLI 可以直接运行 `dontskb schema edits` 离线查看由 OpenAPI 生成的完整操作 Schema。

| `type` | 必填与关键字段 | 行为与约束 |
| --- | --- | --- |
| `insert_blocks` | `parentBlockId`（`null` 表示根）、`beforeBlockId`（`null` 表示末尾）、`nodes` 或 `markdown`（二选一） | 插入原生节点须自带合法唯一 `blockId`；Markdown 插入的块 ID 按 `operationId`、操作序号与树序确定性生成 |
| `replace_block` | `blockId`、`node` | 替换整个块，`node` 自身的 `blockId` 必须等于目标 ID |
| `set_content` | `blockId`、`content` | 只替换子内容，保留原块类型、`blockId` 和属性 |
| `set_attributes` | `blockId`、`attributes` | 合并原生属性补丁，禁止修改 `blockId`，拒绝未知字段 |
| `replace_text` | `blockId`、`text`、`replacement`、可选 `expectedOccurrences`（默认 `1`，范围 `1..100`） | 只匹配同一文本块内的相邻文本节点（可跨 marks，不跨 `hardBreak`、内部链接或子块）；替换文字继承匹配起点的 marks |
| `move_blocks` | `blockIds`、`parentBlockId`、`beforeBlockId` | 按给定顺序移动完整子树，拒绝重叠选区、环路和自身锚点 |
| `delete_blocks` | `blockIds` | 删除完整子树，拒绝重叠、重复和文档根节点 |

## 幂等、冲突与错误恢复

- **预览 `digest` 只防漂移、不当作锁**：`digest` 绑定了账号、文档、基准修订、规范化计划和最终结果，用来确认你提交的就是刚才核对过的候选内容，不替代服务端鉴权或并发锁。计划和摘要对不上时返回 `409 preview_mismatch`。
- **同键重放与冲突区分**：服务端按 `(owner, document, operationId)` 持久化提交回执。用相同的操作号、计划和摘要重试，会直接重放原成功回执（`replayed: true`），不会再多产生一条修订。相同操作号但改了输入会返回 `409 operation_conflict`；新计划携带的 `baseRevision` 已过期时返回 `409 revision_conflict`，服务端不会偷偷重基或自动合并。
- **发出后结果不明怎么恢复**：如果提交后断网、超时或收到 `5xx`，客户端应保留原 `plan`、`digest` 和 `operationId` 原样重试，或先读取文章修订核对结果。不要在没查清前换一个新的 `operationId` 重发，否则可能把同一次改动写两遍。

## 相关文档

- 节点结构规则与分层校验：[内容定义与分层校验](content-contracts.md)
- 服务端事务、回执存储与集成测试：[对外内容操作](../backend/docs/features/content-operations.md)
- CLI `prepare → preview → commit` 用法：[CLI 使用指南](cli.md)
- 内置助手文章审批与回执语义：[个人 Agent 运行与跨端协议](agent-runtime.md)
