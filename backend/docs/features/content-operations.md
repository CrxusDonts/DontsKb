# 对外内容操作

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明知识模块面向 CLI、内置个人 Agent 与自动化工具的统一原生内容读写与语义编辑计划接口。原生正文结构见 [富文本正文](rich-content.md)，公开契约见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml) 与 [公开契约](../contracts.md)，CLI 用法见 [CLI 文档](../../../docs/cli.md)。

知识模块为 CLI、内置个人 Agent 与外部自动化提供同一套原生内容读写与编辑 API。调用方须持有 opaque Bearer 会话，服务端从可信会话推导归属账号。接口仅处理原生 `schemaVersion=4` 正文，不执行脚本，也不包含 Agent 运行时状态。

## 读取接口

| 入口 | 行为 |
| --- | --- |
| `GET /api/v1/documents/{id}/content` | 有界读取 `text`、`markdown` 或 `outline` 视图；可选 `blockId` 限定子树 |
| `GET /api/v1/documents/{id}/blocks/{blockId}` | 读取精确原生 `node`、直接 `parentBlockId` 与文档 `revision`，不截断 JSON |
| `GET /api/v1/documents/{id}` | 整篇无损读取 |

- 有界读取的 `limit` 默认 `12000`，范围 `256..64000` UTF-16 码元；响应包含 `documentId`、`revision`、`schemaVersion`、`view`、`blockId`、`text`、`nextCursor`、`warnings`。无值时 `blockId` 与 `nextCursor` 显式返回 `null`；空正文为空字符串。
- `outline` 返回块 ID、节点类型与每块最多 96 码元摘要，用于快速定位而非替代完整 JSON。`markdown` 视图通过正式 CommonMark 适配输出并附带损失告警；不可直接作为 `doc` 根的结构子树（如 `listItem`、表格行或单元格）在 `markdown` 视图下返回 400，需改用 `text`、`outline` 或精确块读取。
- 续读仅需传 `cursor`（最长 2731 字符的严格 Base64URL JSON 令牌），绑定文档 ID、修订号、视图、子树与 `limit`；同时显式传参时必须与令牌一致，偏移不得越界或切分 UTF-16 surrogate pair。文档修订变更返回 `409 revision_conflict`，令牌非法或参数冲突返回 400；每次读取均重新校验文档归属与活跃状态（回收站或外归属返回 404）。

## 编辑计划

`POST /api/v1/documents/{id}/edits/preview` 请求示例：

```json
{
  "operationId": "11111111-1111-4111-8111-111111111111",
  "baseRevision": 7,
  "operations": [
    {"type": "replace_text", "blockId": "paragraph-1", "text": "旧文字", "replacement": "新文字"},
    {"type": "set_attributes", "blockId": "image-1", "attributes": {"widthPercent": 75}}
  ]
}
```

可选 `title` 仅在显式提供时修改标题（缺省或 `null` 保留原标题，空字符串表示清空标题）。`operations` 最多 100 项，仅当提供 `title` 时才允许为空。拒绝未知 JSON 字段与非法标量类型。单次请求上限 8 MiB，计划累计携带原生节点最多 50,000 个、文本最多 1,048,576 UTF-16 码元，中间临时树逐步检查节点数、深度与文字峰值，最终结果仍须满足全部原生正文约束。

| `type` | 字段与身份规则 |
| --- | --- |
| `insert_blocks` | `parentBlockId`（`null` 为根）、`beforeBlockId`（`null` 为末尾）；`nodes` 与 `markdown` 二选一。原生节点需自带合法 ID；Markdown 插入的块 ID 由 `operationId`、操作序号与树序确定性生成 |
| `replace_block` | `blockId`、`node`；`node` 自身 `blockId` 必须与目标一致，未改动属性由调用方显式保留 |
| `set_content` | `blockId`、`content`；保留原节点类型、`blockId` 与属性，仅替换子节点列表 |
| `set_attributes` | `blockId`、`attributes`；合并原生属性，禁止修改 `blockId`；未知键与非法值拒绝 |
| `replace_text` | `blockId`、非空 `text`、`replacement`（可空）、`expectedOccurrences`（默认 1，范围 `1..100`）；从左到右非重叠匹配，次数不符拒绝 |
| `move_blocks` | `blockIds`、`parentBlockId`、`beforeBlockId`；按序移动完整子树，禁止重复/重叠选区、成环或以自身为锚点 |
| `delete_blocks` | `blockIds`；删除完整子树，禁止重复、重叠及删除 `doc` 根 |

`replace_text` 仅在同一文本块内匹配相邻 `text` 节点（可跨 marks），不跨 `hardBreak`、`internalLink` 或子块。未修改部分保留原 marks，替换文本继承匹配起点的 marks，空替换清理空 `text` 节点。结构操作在独立临时树中执行，允许批次中间短暂缺失必需子项，但最终产物必须完全合法；任何错误均不改动原文。

## 预览与事务提交

- 预览返回 `documentId`、`baseRevision`、`operationId`、`digest`、`resultHash`、`title`、`changedBlockIds`（最多 200 个）、`changedBlockCount`、`truncated` 与 `warnings`，不写文档、历史、回执或附件。预览仅按可信账号只读核验资源元数据，不拉取对象字节或远程 URL。
- `changedBlockIds` 比较原生子树、直接父块与子顺序，属于受影响范围摘要而非完整 diff。
- 确认提交至 `POST /api/v1/documents/{id}/edits/commit`，请求体为 `{plan, digest}`：`plan` 与预览输入完全一致，`digest` 为预览返回的 64 位小写 SHA-256 摘要（绑定账号、文档、修订、规范化计划与最终标题/正文，不含时间戳）。候选不一致返回 `409 preview_mismatch`。首次成功提交通过 `DocumentService.save` 推进一个修订，正文、搜索投影、历史快照与操作回执在同一事务内落库。
- [ContentEditMapper](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/contentedit/ContentEditMapper.java) 把成功回执写入 `knowledge_operations`。用 `owner_id`、`scope = content_edit`、`scope_key = 文档 ID` 和 `operation_id` 查找本次操作。回执保存请求摘要、`digest` 和有界结果，不重复存储全文。
- 提交在事务内先调用 `OwnerLockApi.lockOwner("knowledge", ownerId)` 获取账号级事务咨询锁，再核验活跃文档与回执。同键同计划同 `digest` 重放历史结果（`replayed=true`），不重复推进修订；同键异输入返回 `409 operation_conflict`；过期 `baseRevision` 返回 `409 revision_conflict`，不自动合并或重基。失败不消耗操作号，回执写入失败整体回滚。文档移入回收站后不能凭旧回执绕过活跃状态检查。

## SDK 与 CLI

`@dontskb/sdk` 暴露 `content.read`、`content.block` 与 `edits.preview`、`edits.commit`，类型由 `openapi.yaml` 自动生成。CLI 用法见 [CLI 文档](../../../docs/cli.md)：

```sh
dontskb docs read <id> --view outline --limit 12000
dontskb blocks get <id> --block-id paragraph-1
dontskb changes prepare <id> --base-revision 7 --file operations.json --out prepared.json
dontskb changes preview --file prepared.json
dontskb changes commit --file prepared.json
dontskb media prepare <id> --block-id image-1 --asset-id <new-id> --out media.json
dontskb schema edits
```

`prepared.json` 以原子写入与 `0600` 权限落盘，保存协议版本、规范化服务 origin、账号、文档、完整计划、服务端摘要及本地校验和。`commit` 发送前再次校验结构、origin 与当前账号，不自动重基，以便响应丢失时沿同文件安全重放；发出后遇到网络异常、超时、取消、5xx 或无效成功体标记为 `outcome_unknown`（退出码 `7`）并保留原文件。媒体 `prepare` 读取同一块快照的修订与附件元数据生成 `set_attributes` 计划，图表源码与预览成对替换，不删除历史字节。

## 验证

- 单元测试：[EditableContentTest](../../knowledge/src/test/java/com/donts/backend/knowledge/contentedit/EditableContentTest.java)、[ContentEditFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/contentedit/ContentEditFlowTest.java) 与 [ContentReadFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/contentread/ContentReadFlowTest.java) 隔离外部存储与身份边界，覆盖原生结构、Markdown、marks、摘要与分页游标。
- 集成测试：[ContentOperationsIT](../../backend-app/src/test/java/com/donts/backend/integration/ContentOperationsIT.java) 在独立 Testcontainers PostgreSQL/Redis/SeaweedFS 与打包 JAR 环境中验证并发重放、回执故障回滚、严格输入校验、跨归属资源拒绝及 Unicode 快照游标。
