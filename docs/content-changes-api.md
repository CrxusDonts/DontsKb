# 文档变更 API：Agent 与 CLI 的内容基础

本能力供第二个客户端通过公开 API 读取和修改内容，不依赖浏览器选区。当前仍使用已有访问 JWT、会话撤销和工作区检查；未提供 CLI、Agent 运行时或 PAT。正文继续以带版本 JSON 保存，块不拆为独立数据库记录。

## 读取与变更

所有路径以 `/api/v1` 为前缀，使用 `Authorization: Bearer <access JWT>`。凭据不进入 URL。

| 方法与路径 | 用途 |
| --- | --- |
| `GET /documents/:id/blocks` | 返回文档修订、内容版本和根块子树，每份子树只出现一次 |
| `GET /documents/:id/blocks?blockId=...` | 返回指定块子树及其父块 ID |
| `POST /documents/:id/changes/preview` | 应用并校验变更，返回候选文档，不写数据库 |
| `POST /documents/:id/changes` | 原子提交变更，返回已提交文档和受影响块 ID |

读取结果包含 `documentId`、`revision`、`contentSchemaVersion` 和 `items`。每个 item 包含 `blockId`、`parentBlockId`、`block`；子节点保留在 block.content 中。定位使用稳定 ID，不使用数组下标或编辑器位置。

提交和预览共享以下请求格式，下面的 ID 仅为示例：

```json
{
  "baseRevision": 42,
  "idempotencyKey": "019a0000-0000-4000-8000-000000000001",
  "operations": [
    {
      "type": "replaceBlockContent",
      "blockId": "intro",
      "content": [{ "type": "text", "text": "新的说明" }]
    },
    {
      "type": "updateBlockAttributes",
      "blockId": "illustration",
      "attributes": { "alt": "新的图片说明" }
    }
  ]
}
```

可同时提供 `title`；标题使用统一领域归一化规则。`operations` 最多 100 项；只有修改标题时才可以为空。成功响应包含 `document`、`changedBlockIds`、`preview`、`replayed`。预览中的 revision 是候选修订，并不代表已经提交。

## 基础操作

| type | 字段与语义 |
| --- | --- |
| `insertBlocks` | `parentBlockId`（null 为文档根）、`beforeBlockId`（null 为末尾）、非空 `blocks` |
| `replaceBlockContent` | `blockId`、`content`；替换该块的内容，保留块类型、属性和身份。替换富文本会按请求重建相应 marks，客户端须明确保留需要的格式 |
| `updateBlockAttributes` | `blockId`、`attributes`；合并允许的节点属性，禁止修改 blockId；未知属性或非法值报错 |
| `moveBlocks` | 非空 `blockIds`、`parentBlockId`、`beforeBlockId`；按给定顺序移动，保留整个子树身份 |
| `deleteBlocks` | 非空 `blockIds`；删除所选块及其全部后代 |

插入的新块及后代由调用者提供新 ID；复制可复用共享 `duplicateBlockWithFreshIds`。重复 ID、选择自身及后代、移动到自身内部和无效锚点均拒绝。前一条操作插入的块可由后一条操作按 ID 引用。每一步保持 ID 可唯一定位，最终正文必须通过当前完整结构校验：例如删除最后一个必需块时，应在同一批次插入合法替代块，而不是期待服务器自动修复正文。

`changedBlockIds` 包含直接受影响的块和相关子树；插入、移动、删除时还包含直接父块，按首次出现去重；已删除 ID 也可能出现在列表中。它是变更范围，不是正文的另一个权威副本。

## 原子性、重试与并发

服务端在现有工作区事务锁内读取当前文档并检查修订。整个变更集只推进一次文档 revision，正文、搜索/链接/资源投影、前后历史和成功回执一起提交；任意失败全部回滚。既有 Web 整篇保存也通过同一持久化入口。

幂等键按工作区、文档、当前操作者隔离。相同键和相同请求在成功后重试会返回原结果，`replayed: true`，不会再次写入或生成历史。JSON 对象字段顺序不影响请求摘要，操作数组顺序影响摘要。更换同一键的请求内容返回 `IDEMPOTENCY_CONFLICT`（409）；新的键配旧修订返回修订冲突（409）。历史成功结果可能比当前文档旧，客户端不能据此降低自己已经观察到的修订。

失败不消耗幂等键；预览不写回执、不增加历史、不更新文档。预览成功不保证稍后提交成功，正式提交仍检查当前修订、资源状态和权限。已经提交后再次预览旧请求不等于读取成功回执：预览仍要求当前修订匹配；需要确认丢失响应时重试提交。

内容操作错误使用结构化 `code`、`operationIndex` 和可选 `blockId`。operationIndex 从 0 开始，-1 表示输入内容/批次整体有问题；最终结构校验失败关联批次末项，不代表能精确定位到唯一致因操作。不存在资源、文档及权限错误继续复用已有规则。

本阶段使用整篇修订冲突，不自动合并两个客户端的不同块修改。冲突后应读取新版本，重新形成变更集。

## 图片、图表与历史

图片展示属性可以独立更新。替换图片字节时先走现有附件上传/完成校验，获取新的不可变资源，再提交引用。旧资源仍供历史使用。

图表块通过 `sourceAssetId` 和 `previewAssetId` 成对引用源文件及预览；修改这两个字段使用同一个属性操作或变更集。资源必须已激活且属于当前工作区，预览和提交都执行此检查。当前 Web 已在两份文件上传成功后发布引用；本 API 复用该生命周期，不在数据库事务里调用 R2。

本阶段只支持整张图的引用替换及属性修改，不提供 draw.io 内部 cell 编辑、服务端 XML 渲染，或源文件与预览视觉一致性的证明。调用者负责准备对应预览。上传后但提交失败的资源可能暂时没有引用，沿用现有清理策略。

每次成功变更创建 `before-change` 和 `change` 历史，来源由服务端指定为 `api`；客户端不能冒充其他操作者或来源。`document_changes` 保存操作者、摘要、修订和原响应，用于持久重试及追溯。回执包含文档快照，当前不自动过期；备份容量需计入这部分数据。恢复仍创建新修订，不覆盖已有历史。

## Web 外部修订协调

打开的文档在页面可见时每 30 秒检查，并在窗口重新获得焦点时刷新；隐藏时暂停轮询，同一个查询不并发重叠。

仅在草稿检查完成、无上传/替换/保存任务且本次编辑会话没有编辑历史时，自动接收更新。存在草稿、上传或本次会话已编辑过（包括已经自动保存）的情况，保留本地正文并进入已有冲突协调，以保护 undo。用户显式采用服务器版本后才替换正文。晚到的保存响应不能把查询缓存退回旧修订，也不能删除后续草稿。

## 验证与接入边界

操作内核使用真实内容 schema 测试嵌套结构和失败原子性。HTTP 测试验证 JWT、工作区、请求 schema 与错误；独立 PostgreSQL 用例验证并发幂等、资源校验、历史及回执故障后的整事务回滚。隔离 Chromium fixture 验证外部更新与撤销/冲突交互。

接入 CLI/Agent 时复用生成的 OpenAPI 客户端和上述接口。范围受限凭据、批量跨文档任务、细粒度并发合并和图内部编辑属于后续能力，不在本轮基础改造中。

内部内容类型与可组合校验边界见[内容契约](content-contracts.md)。

语义化 `replaceImage` / `replaceDiagram`、结果 `summary` 与孤立资源保留规则见[媒体操作与生命周期](media-operations.md)。
