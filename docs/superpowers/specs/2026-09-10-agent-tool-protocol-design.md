# Agent 工具协议与职责边界设计

[返回项目首页](../../../README.md) · [文档导航](../../README.md) · [内置助手](../../internal-agent.md) · [Agent 运行协议](../../agent-runtime.md)

本设计针对 2026-09-10 复现的内置助手生产失败，重新划分模型、应用与追踪的职责边界。它不改变正式内容的权威格式、原子写入端口和不可变提案确认机制。

## 1. 已核实的问题

以 `9bfa1c6d` 为基准逐条核对代码，全部复现。

| # | 问题 | 代码依据 |
| --- | --- | --- |
| 1 | `prepare_change` / `prepare_page_operation` 用 `requestJson` 字符串承载 Tiptap 节点树，模型必须为 24 种可寻址节点类型手写 `attrs.blockId` | `agent-tools.ts:66-86`、`agent-tools.ts:93-101`；`tiptap/block-id.ts` 的 `BLOCK_ID_NODE_TYPES` |
| 2 | `ContentOperationError` / `ContentValidationError` 不在 `describeToolFailure` 名称映射中，其携带的 `issues[]`（code / path / blockId / message）被整体丢弃，只剩 `tool_failed` + `retryable:false` | `agent-tool-failure.ts:19` 对照 `content-operations.ts:185`、`content-validation.ts:22-27` |
| 3 | `baseProposalId` 暴露为模型可自由填写的参数，但实现要求它恒等于应用注入的 `refinementProposalId`；模型使用已生效提案的 ID 时只得到无信息的 `invalid_arguments` | `agent-tools.ts:71-77` |
| 4 | 未使用 Pi 0.85.1 已提供的 `transformContext` / `convertToLlm`；工具结果全部 `JSON.stringify` 进 `content[0].text`（单条上限 100 KB）并永久留在 transcript 与检查点中，`details` 恒为 `{}` | `pi-agent-engine.ts:31-44`、`agent-tool-failure.ts:24-28`；Pi `AgentOptions` 与 `AgentToolResult` |
| 5 | 每个 trace 的 steps 共享 96 KB 捕获预算，而 `model_request` observation 捕获**完整消息历史**，几次模型调用后预算耗尽，后续工具错误诊断出现 `capturedBytes:0` | `langfuse-agent-observer.ts:88`、`agent-observation-content.ts:1,115`、`pi-agent-engine.ts:50-51` |

失败样本的独立验证：`.data/review-validation-result.json` 记录该表格请求产生 49 个 `missing_block_id`；只补齐新节点 ID、其余内容不变，校验结果为空数组。表格结构本身合法，缺的只是应用本该负责的身份分配。

另有一个语义问题：`agent-service.ts:157` 把「本轮没有待确认提案」一律记为 `completed`，无法区分回答完成、部分工具失败和预算耗尽。

## 2. 业界依据

**Notion**（[Markdown 内容 API](https://developers.notion.com/guides/data-apis/working-with-markdown-content)、[update page markdown](https://developers.notion.com/reference/update-page-markdown)）是与本仓库最接近的生产先例：底层仍是块结构，对 Agent 暴露 Markdown 读写。四条可直接借鉴的决定：

1. Markdown 参数与块参数**互斥**，不是同一字段的两种写法。
2. Markdown 无法表达的块输出为 `<unknown>`，并明确写出逃生口——「You can use the block-based API to retrieve structured data for any unsupported block types you encounter.」能力不因交换格式而损失。
3. **块 ID 由 Notion 分配**，调用方从不提供。
4. 局部更新用精确字符串 search-and-replace，多命中时必须显式传 `replace_all_matches: true`。

**Pi 0.85.1**（已按 `node_modules` 中实际安装的 `.d.ts` 核对，未照搬上游 main）：`transformContext` 在 `convertToLlm` 之前裁剪 `AgentMessage[]`；`convertToLlm` 决定哪些消息进入模型；`CustomAgentMessages` 支持声明合并；`AgentToolResult` 的 `content` 给模型、`details` 给日志与 UI；工具调用与结果在裁剪后仍保持配对。这些正是问题 4 所需的扩展点，当前一个都没用。

**Anthropic**（[Writing tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents)）：工具面向任务而非包装内部 API，返回可执行的错误反馈，合并工具以减少上下文浪费。**LangChain**（[tools](https://docs.langchain.com/oss/javascript/langchain/tools)、[human-in-the-loop](https://docs.langchain.com/oss/javascript/langchain/human-in-the-loop)）：区分模型参数与运行时上下文，审批依赖持久化状态而非模型推断。

结论：采用 **Markdown 优先 + 结构化逃生口**。纯 Markdown 会移除创建 callout、分栏、折叠块和 Draw.io diagram 的现有能力，属于功能回退；Notion 的做法证明双路径互斥并不导致职责模糊。

## 3. 责任边界

```mermaid
flowchart LR
    Model["模型<br/>写作意图 + 稳定目标引用"] -->|"edits[]"| Adapter["agent-content-edits.ts<br/>协议适配（新增）"]
    Adapter -->|"ContentOperation[]"| Changes["DocumentChangesService<br/>既有原子写入端口"]
    Editor["@dontskb/editor<br/>fromMarkdown · repairMissingBlockIds<br/>applyContentOperations · 校验"] --> Adapter
    Editor --> Changes
    Changes --> DB[("PostgreSQL<br/>Tiptap JSON 权威正文")]
```

| 层 | 拥有什么 | 明确不拥有什么 |
| --- | --- | --- |
| 模型 | 写作意图、目标块的稳定引用、Markdown 片段 | 节点身份、审批状态、内部格式细节 |
| `agent-content-edits.ts`（应用层，新增） | `edits` 协议解析、Markdown/结构化片段到 `ContentOperation[]` 的确定性转换、新节点身份分配、面向模型的错误投影 | 数据库访问、修订校验、事务、领域规则 |
| `packages/editor` | 内容格式、Markdown 编解码、blockId 生成与修复、原子操作与校验 | Agent 协议、审批语义 |
| `DocumentChangesService` 及写入适配器 | 修订并发、资源归属、事务一致、历史与投影 | 协议转换 |
| `pi-agent-engine.ts` | 运行时预算、上下文裁剪、结果分流、追踪配对 | 内容规则、审批决定 |

适配层是纯函数：输入文档快照与 `edits`，输出 `ContentOperation[]` 与说明。它不新增第二条写入链路——每一种 edit 都映射到既有 `ContentOperation`。

## 4. 内容工具协议

`prepare_change` 保留工具名，替换输入结构。去掉 `requestJson` 字符串和 `baseProposalId`。

```json
{
  "documentId": "uuid",
  "baseRevision": 16,
  "title": "可选，仅改标题时单独提供",
  "summary": "本轮修改摘要",
  "edits": [
    { "type": "insert", "afterBlockId": "…", "markdown": "| 列 | 列 |\n|---|---|\n| a | b |" },
    { "type": "replace_text", "blockId": "…", "find": "旧词", "replace": "新词" }
  ]
}
```

### edit 词汇表

八种，互不重叠。`markdown` 与 `blocks` 在同一 edit 内互斥。

| type | 输入 | 映射到既有操作 |
| --- | --- | --- |
| `insert` | 锚点（`afterBlockId` / `beforeBlockId` / `parentBlockId` + `at:'start'\|'end'`，恰好一种）+ `markdown` 或 `blocks` | `insertBlocks` |
| `replace` | `blockId` + `markdown` 或 `blocks` | 同类型单块 → `replaceBlockContent`（保留身份）；否则 `deleteBlocks` + `insertBlocks` |
| `replace_text` | `blockId` + `find` + `replace` + 可选 `replaceAll` | `replaceBlockContent`（仅重写命中的那一个 text 节点，其余子节点与 marks 原样保留） |
| `delete` | `blockIds[]` | `deleteBlocks` |
| `move` | `blockIds[]` + 锚点 | `moveBlocks` |
| `set_attributes` | `blockId` + 属性补丁（禁止 `blockId`） | `updateBlockAttributes`，与当前属性合并后经 `validateContentAttributes` 校验 |
| `set_image` | `blockId` + `assetId` | `replaceImage` |
| `set_diagram` | `blockId` + `sourceAssetId` + `previewAssetId` | `replaceDiagram` |

`prepare_page_operation` 同样去掉 `requestJson`，`create` 的正文改用 `markdown` 或 `blocks`。

### 身份规则

- 新节点 ID 一律由应用生成：Markdown 路径复用 `fromMarkdown`（内部已调用 `repairMissingBlockIds`）；`blocks` 路径先递归剥离模型提供的全部 `attrs.blockId`，再调用 `repairMissingBlockIds`。模型无法劫持或重建已有节点身份。
- `replace` 命中「片段产出恰好一个块、类型与目标一致、目标不是 atom/媒体节点」时保留目标 `blockId`，使内部链接锚点和变更对比保持稳定；否则视为新节点。
- 只转换本次新增或明确替换的片段。已保存正文永不经过 Markdown 往返，媒体、布局和既有 `blockId` 不受影响。

### Markdown 能力边界

`fromMarkdown` 覆盖段落、标题、列表、任务列表、引用、代码块、GFM 表格、链接、强调、删除线、分隔线。**Mermaid 就是 `language:'mermaid'` 的 codeBlock**，围栏代码块可直接往返。callout、分栏、折叠块、diagram、assetImage、attachment、文字颜色与高亮、对齐属性不在 Markdown 表达能力内，走 `blocks` 或 `set_attributes` / `set_image` / `set_diagram`。工具说明必须写明这条边界，避免模型伪造结构。

Markdown 中的图片语法在缺少资源上下文时降级为可读文本并产生 `EXTERNAL_IMAGE` 告警；告警随结果返回，提示模型改用 `set_image`。

### 精确文本替换

`replace_text` 只在目标块的直接 inline 内容中匹配。三种失败都返回可操作信息：

- 零命中：返回该块当前纯文本摘录，提示改用 `replace`。
- 多命中且未传 `replaceAll`：返回命中次数，要求显式传 `replaceAll` 或缩小范围。
- 命中跨越多个 text 节点（例如中间夹着加粗）：说明原因并指向 `replace`。
- 命中位于更深的子块：返回真正直接包含该文本的 `blockId` 与类型，模型改为定位该块。

## 5. 错误协议

`AgentToolFailure` 增加结构化 detail，`describeToolFailure` 补齐内容层错误映射。

新增 code：`content_invalid`（可重试，携带投影后的 issues）、`ambiguous_target`（可重试，携带候选与摘录）、`proposal_state_conflict`（不可重试，携带权威提案状态）。

返回给模型的失败对象包含 `code`、`retryable`、`nextAction`、以及有界的 `issues`（最多前 10 条，仅保留 `code`、`path`、`blockId`、`message`）和 `expected` / `provided` 之类的定位字段。`nextAction` 必须针对具体 code，不再复用通用文案。

原始数据库异常、凭据和任意异常文本仍不跨越该边界：只有白名单错误类的结构化字段被投影。

**有限自动修正**：引擎按 `toolName + 参数哈希 + errorCode` 记录本轮失败签名。同一签名再次出现时把 `retryable` 降为 `false` 并给出「停止并如实说明」的 `nextAction`，避免模型在没有新信息时反复试错，也避免让用户通过反复选方案帮忙排查内部参数错误。

## 6. 提案生命周期

- `baseProposalId` 从模型可见参数中移除。应用已按运行绑定 `refinementProposalId`（`agent-service.ts:153`），refinement 由应用自动合并，模型无需也无法构造流程状态。
- 选中的提案已应用、已过期或被拒绝时不是合法 refinement 基线；此时 `prepare_change` 基于正式文档与当前 revision 创建新提案，并在结果中返回权威的 `proposalState`。
- 结果统一附带简短权威状态：`proposalId`、`status`、`baseRevision`、当前文档 revision、以及已应用时的写入回执。
- 确认 digest、幂等操作键、`executing` 重放和并发保护全部保留。聊天文本仍不视为确认或写入证据；`read_change_receipts` 仍是结果的权威来源。

`baseRevision` 保留为模型显式声明：它是乐观并发令牌，且转换 `edits` 本来就需要当前快照。校验提前到转换之前，冲突时返回 `expected` 与 `provided` 两个数字。

## 7. 运行时与可观测性

**上下文分流**（问题 4）：`transformContext` 对较旧的工具调用参数与结果做压缩：保留最近约 12 KiB 完整载荷，更早的替换为白名单事实摘要，同时严格保持 `toolCall` 与 `toolResult` 配对，并始终保留未解决的失败——它是模型唯一的修复输入，压缩它只会导致盲目重试。压缩只作用于发给模型的请求，transcript 与检查点保留完整载荷。

> **实现差异**：原计划的“完整结构化结果放进 `details`”未实施。已按安装版本核实：Pi 0.85.1 把 `details` 写入 `ToolResultMessage`，因此它进入 `agent.state.messages` 和被持久化的检查点，而 `openai-responses-shared.js:210-226` 只序列化 `content`——`details` 既到不了模型，也无法减小检查点；`transformContext` 的返回值同样不落盘，不能用于瘦身。现有消费方（`proposalId`、`hasMore`、`sources`、`resultCharacters`、观测 `output`）都读取已限界的 `content` 文本，填充 `details` 只会让检查点体积近乎翻倍而没有行为收益。`convertToLlm` 同理未改：默认实现已过滤为 `user|assistant|toolResult`，正是本设计需要的集合。

**追踪分流**（问题 5）：`model_request` observation 不再捕获完整 `context.messages`，只捕获消息计数、工具数、系统提示与上下文字符数、最大输出以及最新一条消息的角色与工具名；完整 transcript 由检查点保存，Langfuse 本就不是历史的权威来源。`createObservationContent` 拆出独立的 32 KiB 诊断预算，只由 `failed` / `conflict` / `unknown` 结尾的 observation 消费，模型输入体量无法再挤占它。错误的 issue code 与数量、期望与实际修订号、重复失败次数另存为 `dontskb.error.*` span 属性，即使关闭内容捕获也保留。

**运行结果语义**：由本次运行自身的步骤事件推导，写入 `dontskb.run.outcome`，取值为 `answered`、`answered_with_failed_steps`、`waiting_confirmation`，不把未知完成度伪装成成功。不新增数据库列。

> **实现差异**：取值收敛为三个而非原列的五种，且只写入追踪属性、不新增 SSE 字段。“预算耗尽”已作为 `AgentExecutionError` 抛出并落在 catch 分支的 `errorCode` 上；“已确认写入”属于审批 trace，该 trace 已区分 applied / rejected / conflict / expired / failed，由运行 trace 断言它会跨越职责边界。运行状态本身已区分 `completed` 与 `waiting_confirmation`，失败步骤已通过 `tool_status` 事件送达并由前端渲染，因此无需改动公开 DTO，也无需重新生成 OpenAPI。

## 8. 交付阶段

**阶段一：协议与职责边界**（问题 1、2、3）

| 文件 | 改动 |
| --- | --- |
| `agent-content-edits.ts` | 新增：`edits` schema、确定性转换、身份分配、edit 级错误 |
| `agent-tool-failure.ts` | 结构化 detail、新 code、内容层错误映射 |
| `agent-tools.ts` | `prepare_change` / `prepare_page_operation` 去 `requestJson`、去 `baseProposalId` |
| `agent-refinement.ts` | 应用绑定提案状态，抛出 `proposal_state_conflict` |
| `agent-policy.ts` | 系统提示与新协议一致 |
| `agent-step-summary.ts` | 摘要 `edits` 而非 `requestJson` |
| `apps/web/src/features/agent/` | 展示失败原因、issues 与新摘要字段 |

**阶段二：运行时与可观测性**（问题 4、5）

| 文件 | 改动 |
| --- | --- |
| `agent-context-compaction.ts` | 新增：请求前压缩较旧工具载荷，保持配对并保留未解决失败 |
| `pi-agent-engine.ts` | 接入 `transformContext`、重复失败守卫、限界后的 `model_request` 输入 |
| `agent-tool-failure.ts` | 重复失败守卫与 `failureFacts` 投影 |
| `agent-observation-content.ts` | 诊断预算独立 |
| `langfuse-agent-observer.ts` | 错误与运行结果属性常驻，失败步骤走诊断预算 |
| `agent-service.ts` | 由步骤事件推导运行结果语义 |

两阶段各自可独立验证和回退。提案持久化结构不变：`agent_proposals.request` 继续保存转换后的 `documentChangeRequestSchema` 结果，因此确认、digest、幂等和 `combineRefinement` 路径无需迁移。

## 9. 验收

确定性优先，不追求边界用例数量：

1. 空文章一次生成正文、GFM 表格和 Mermaid，产出完整有效提案（复现原失败场景）。
2. 局部润色只改动目标块，其他块与媒体的 `blockId` 与属性不变。
3. 待确认提案继续润色，由应用合并既有操作。
4. 确认后继续编辑，创建基于当前 revision 的新提案，不误用旧提案状态。
5. 可修复输入错误能自动修正；相同错误重复出现时停止而不是继续试错。
6. 版本冲突返回 `expected` / `provided`，不静默覆盖。
7. 前端能展示步骤详情、失败原因与确认结果。

真实模型任务只评估完成率、用户介入次数、工具错误数和 token 消耗，不把某条固定工具调用路径当成唯一正确答案。

## 10. 当前限制

- Markdown 无法表达的结构仍需模型使用 `blocks`；该路径比 Markdown 更容易出错，但已不再要求模型编写节点身份。
- `replace_text` 不支持跨格式 run 的匹配，需回退到整块 `replace`。
- 阶段二的重复失败守卫按运行计数，跨运行不累积。
- 守卫位于工具 `execute` 包装内，而不是 `afterToolCall`：已核实 Pi 0.85.1 对“立即失败”（schema 校验不通过、未知工具、abort）不执行 `afterToolCall`（`agent-loop.js:305-317`），且只有 `execute` 抛出的文本会到达模型。代价是 Pi 层 TypeBox 拒绝（`additionalProperties: false`、缺少必填字段）会绕过 `parseToolArguments` 与守卫，模型看到 Pi 的原始校验消息，而不是投影后的字段路径与修复动作。
- 压缩阈值固定为超过 24 KiB 触发、保留最近 12 KiB，未按模型上下文窗口自适应。
- Langfuse 不再保存完整模型 transcript；需要逐字回放时使用检查点数据。
