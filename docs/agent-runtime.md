# 个人 Agent 运行与跨端协议

[首页](../README.md) / [文档中心](README.md) / 个人 Agent

> [!NOTE]
> 本文面向前端、原生客户端与产品读者，说明个人 Agent 如何运行、跨端 HTTP 与 SSE 协议怎么约定，以及各端接入时的边界。Java 引擎内部结构、AgentScope `2.0.5` 接入、数据库表、事务租约、超时预算与服务端配置见[后端 Agent 运行实现](../backend/docs/agent-runtime.md)。

DontsKb 的个人 Agent 运行在 `backend/agent`（Java 25 + Spring MVC + AgentScope Java `2.0.5`）。系统不设总开关；只要账号在「设置 → 模型服务」里配好有效模型，Web、macOS 和 Android 就能直接发起对话。没有有效模型时，界面会如实提示不可用，不会用假数据兜底。

相关文档：
- 能力范围与设置入口：[内置写作助手](internal-agent.md)
- Web 与 Flutter 界面交互和前端代码入口：[Agent 工作区](agent-frontend.md)
- 专项设计：[工具契约审计](designs/agent-tool-contract-audit.md) · [派生子 Agent](designs/agent-subagents.md) · [上下文压缩](designs/agent-context-compaction.md) · [分层记忆](designs/agent-layered-memory.md) · [远程 MCP 连接](designs/agent-mcp-connections.md) · [执行过程交互](designs/agent-execution-panel.md)
- 服务端专项：[原生语义与作品准备](../backend/docs/features/agent-rich-content.md) · [E2B 代码沙箱](../backend/docs/features/agent-sandbox.md)

## 统一任务入口与执行主链路

不论是普通提问、查资料还是改文章，客户端都只调用同一个幂等入口 `POST /api/v1/agent/conversations/{id}/messages`。后端统一按单一任务模型（`kind = "agent"`）执行，前端不再提供任务类型下拉菜单，也不在界面上猜测任务类别。

```mermaid
flowchart LR
  Client["Web / Flutter 客户端"] -->|"POST /messages (operationId)"| API["Java Agent 接口"]
  API -->|"原子写入消息并入队"| Worker["AgentWorker + AgentScope 2.0.5"]
  Worker -->|"SSE (schemaVersion=2)"| Client
  Worker -->|"需人工确认 (default / ask_user / MCP 扩权)"| Proposal["不可变提案"]
  Proposal -->|"确认 / 回复 / 授权"| API
  Worker -->|"Bypass 模式且已获授权"| AutoWrite["业务事务 + OperationReceipt"]
  AutoWrite -->|"文章编辑生成 Checkpoint"| Client
```

一条消息发出后，服务端先在单个数据库事务里落库并入队，随后由后台 worker 驱动模型循环，并通过 SSE 把思考摘要、工具进度、回答增量和提案状态持续推回客户端。

### 消息受理、排队与补充引导

- **一个入口承接五种动作**：请求里的 `action` 支持 `auto`、`new_task`、`steer`、`resume` 和 `status_query`。普通提问（`auto` / `new_task`）入队后立即返回 HTTP 200，后台马上开始流式输出；`status_query` 不入队、不消耗模型预算，直接返回一条 `status_reply` 状态消息（`linkedTaskId = null`）。
- **可附带的结构化输入**：发送时可以携带 `contextRefs`（用 `@` 选中的已保存文章、收集卡片或历史产物，页面和卡片合计最多 5 项）、版本化的 `targetRef` + `rework`（针对某版产物定向修改或返工）、`documentDraft`（把产物转为新建或插入文章的草稿请求）、`executionInputs.inputAssetIds`（本地上传附件，单文件最多 6 MiB、每任务最多 5 个）、`skillIds`（输入 `/` 选中的技能，最多 5 项），以及固定工作流参数（卡片整理 `organize_capture` 与改图 `replace_article_diagram`）。
- **防止前后端状态错位**：请求可附带 `expectedApprovalMode` 与 `expectedSelectionRevision`。如果发送瞬间另一端刚切过审批模式或模型，服务端返回 `409 operation_conflict`，客户端保留输入草稿让用户确认后再发。
- **草稿、排队、补充与停止**：
  - 首页和「新对话」共用一份本地草稿，发出第一条消息时才建立服务端会话；本地回显按 `operationId` 与服务端回执合并，避免重复上屏。
  - 当前任务还在跑时继续发送，新消息会排在输入框上方的队列里，等待期间可以直接改文字（`PATCH /tasks/{id}`）或移出队列（`POST /tasks/{id}/queue-action`）。
  - 如果想调整当前回答的方向，输入纯文字后点「补充到当前任务」（或把排队中的纯文字转为补充），服务端会沿用已有资料和预算推进 `goalRevision`，并撤销尚未生效的旧提案。带附件、引用或指定技能的消息会保留为独立任务，避免丢掉这些输入。
  - 停止任务（`POST /tasks/{id}/cancel`）先进入 `stopping`，等后台确认中止后转为 `cancelled`；关掉标签页或断网只是停止监听，不会中断后台执行。
  - 若任务因服务重启中断（`blocked/execution_interrupted`）或达到执行预算上限（`agent_budget_exhausted`），已收集的材料、进度和回执都会保留。客户端根据服务端的 `canResume` 显示「继续任务」，用户点击后才开启新的预算轮次。
  - **修改最近一次消息（原地替换重跑）**：针对当前会话严格最近一轮且处于 `completed` / `blocked` / `cancelled` / `waiting_confirmation` 的普通任务（非定时、非工作流、无 `executing`/`unknown` 外部写入与未知交付、其后无压缩锚点或独立消息、且无其他活跃/排队任务），`POST /api/v1/agent/conversations/{id}/messages` 支持成对传入可选 `replaceTaskId` 与 `replaceTaskRevision`（仅允许 `action` 为 `auto` 或 `new_task`）。服务端在单会话锁事务内将旧任务软标记 `superseded_by_task_id`（若原为 `waiting_confirmation` 则先取消、递增 `fence` 并作废挂起提案）、清理未完成的后台记忆回顾与旧情景向量、按序推送旧任务 `task` 更新（携带 `supersededByTaskId`）与新消息/新任务事件（附带回落基线后的 `contextUsage`），并返回 `resolution = "task_replaced"` 及 `supersededTaskId`（复用同一 `operationId` 幂等重放）。被替换的旧一轮彻底退出后续模型上下文、工作集、快照、分支、情景/向量记忆与暖沙箱复用，未替换任务数上限保持 100（替换净增 0，单会话总任务行硬上限 300）；若被替换的是未手动改名会话的首轮，立即刷新占位标题并重置 `auto_titled_task_id` 以允许新一轮再次 AI 自动命名；已落库的知识库、记忆或定时任务副作用不会自动撤销。

### 引用依据、会话提示与定位

- **消息快照与来源核验**：用户发出的消息会记住当时附带的文章标题和用途；点开文章时客户端仍先校验当前访问权限。回答下方的参考来源只列出本轮真正读过的冻结材料。通用任务结束前会核对回答里的材料引用，如果发现模型漏读了来源，会尝试在任务内补读一次；若旧候选答复被撤回，客户端收到带 `discarded: true` 的 `message_closed` 事件后会将其隐藏。
- **会话目录与 `attention` 提示**：`GET /api/v1/agent/conversations` 返回最近 50 个本人会话，按本地日期（今天、昨天、过去 7 天、更早）分组并支持按标题搜索。每个会话只通过 `attention` 列出具体需要留意的入口：正在排队、运行或停止中的任务，以及当前目标修订下未过期且等待用户决定的 `pending` 提案（`executing` 和 `unknown` 不算待确认）。
- **标题生成、重命名与深链定位**：新会话首条消息会先清洗 Markdown/链接后截取不超过 36 个 Unicode 码点作为即时占位标题；非派生会话在首轮任务完成后若仍未手动命名，服务端异步触发一次性低思考轻量模型调用生成 6–18 字精炼标题，原子写入（`WHERE NOT title_manually_set`）并通过 `title_changed` SSE 事件实时同步各端侧栏与标题栏。`PUT /api/v1/agent/conversations/{id}/title` 支持把已保存会话改名为 1 至 80 个 Unicode 码点（同样推送 `title_changed`），后续自动命名或消息不会覆盖手动标题。Web 通过 `/agent?c=<conversationId>&task=<taskId>&proposal=<proposalId>` 定位到指定任务或提案；跳转后只聚焦内容区域，不会把焦点放到写入按钮上，防止误触确认。

## 审批模式、提案体系与 Bypass 恢复

Agent 不能跳过服务端直接改写你的知识库。凡是涉及正式文章、收集卡片或外部服务的写入，都会先生成一份不可变的提案记录（`agent_proposals`），真正提交后才会产出权威操作回执（`OperationReceipt`）。

### 默认审批与 Bypass 免审批

审批模式只有两档：`default`（默认审批）和 `bypass`（Bypass 免审批），按三个层级逐级生效：

| 层级 | 接口与持久化位置 | 生效范围 |
| --- | --- | --- |
| 账号默认 | `GET/PUT /api/v1/agent/approval-settings`（带 `operationId` 与 `baseRevision` 乐观锁） | 只影响之后新建的会话，不改动已有会话 |
| 会话当前 | `PUT /api/v1/agent/conversations/{id}/approval-mode`（广播 `approval_mode_changed` SSE） | 只影响之后新提交或定时触发的任务；建会话时可用 `initialApprovalMode` 覆写，另开分支继承源会话模式 |
| 任务冻结 | 入队时冻结进任务 `CapabilitySnapshot.approvalMode` | 在途任务、审批恢复与补充引导期间始终沿用该值 |

- **Bypass 如何自动落库并兜底**：当任务冻结为 `bypass` 模式时，已获授权范围内的文章新建/修改（`write_doc`/`edit_doc`，含卡片整理 `organize_capture` 与改图 `replace_article_diagram`）、系统领域可逆写操作（`capture`/`manage_doc`/`workspace` 及 `manage_blog` 中的 `unpublish`/`update_meta`/`share_revoke`，以及历史 `create_capture`）以及已授权资源的外部 MCP 写入（`mcp_call(mode="action")`），都会跳过人工确认等待，在单次工具调用内直接生成带 `autoApproved: true` 标记的不可变提案，再按常规归属与修订号校验提交正式事务并返回权威 `applied` 回执。
- **改后一键恢复（Checkpoint）**：Bypass 模式下自动完成的已有文章编辑（`autoApproved && baseRevision >= 1`），在前端会显示为 Checkpoint 卡片。你可以随时点「查看变更」核对差异，或点「恢复改前」（调用 `POST /api/v1/documents/{id}/versions/{baseRevision}/restore` 做修订校验恢复；如果文章之后又被手工改过，服务端会返回 `409` 提示冲突，不会硬覆盖新内容）。
- **Bypass 也不会跳过的五类停顿**：`ask_user` 结构化澄清提问、`mcp_call(mode="request_access")` 首次接入或扩大外部服务范围、**高敏对外公开系统操作（`manage_blog` 的 `publish` 公开发布博客与 `share_create` 创建对外分享链接，均标记 `requiresExplicitApproval: true`）**、文档修订冲突（`conflicted`），以及已发出但结果不明的外部写入（`unknown`）。这些场景涉及对外公开、额外授权或数据分歧，必须交由人来决定。

### 五类提案与确认语义

| 提案类型 | 触发场景与界面预览 | 决策接口与关键约束 |
| --- | --- | --- |
| 文章新建 / 修改 | `write_doc` / `edit_doc`（无状态直写内核编译并校验后单跳 `ToolSuspendException` 挂起）；卡片先展示最多 12 行增删差异预览，可展开全文或切换原生只读视图，并显示基准修订、转换告警和有效期。修改覆盖文字、列表、表格、内嵌 HTML/Mermaid/draw.io 作品与沙箱图片；审批中的 HTML 默认暂停，由用户手动开启隔离预览 | `POST /proposals/{id}/confirm`（传 `digest` 与 `operationId`）或 `/reject`。确认前客户端检查本机草稿并协调编辑器保存；服务端复用 `KnowledgeEditApi` 在同一事务里校验修订号、写历史和更新投影。若文章期间已有新修订，保留原提案并标出冲突，不自动合并 |
| 通用系统操作（`system_action`） | `capture`、`manage_doc`、`manage_blog`、`workspace` 的写操作；通过 `ProposalDetail.systemAction` 展示领域标签、中文标题、风险等级（`low`/`medium`/`high`）、目标对象链接及字段级 `before -> after` 变更清单 | `POST /proposals/{id}/confirm` 或 `/reject`。可逆内部写操作支持 Bypass 自动批准执行并回传 `OperationReceipt`；高敏对外操作（`publish`、`share_create`）带 `requiresExplicitApproval: true`，任何模式下均强制暂停等待人工确认。严禁暴露永久物理删除、认证/会话、密钥/代理或审批模式切换 |
| 收集箱文字卡片（历史 `capture_note`） | 保留对历史 `create_capture` 提案与轨迹的只读兼容；新任务统一通过 `capture` 工具的 `system_action` 提案完成 | `POST /proposals/{id}/confirm` 或 `/reject`（历史兼容路径保留） |
| 外部 MCP 写入 / 接入授权 | `mcp_call(mode="action")` 展示连接名、工具名、风险标签与完整 JSON 参数；`mcp_call(mode="request_access")` 写明用途与建议范围（GitHub 精确到仓库，自定义服务明确说明授权整条连接） | 外部写入走 `/confirm` 或 `/reject`；接入授权走 `POST /proposals/{id}/authorize-mcp` 或 `/reject`。若请求已发往外部服务但丢失响应，提案转为 `unknown`，系统停止自动重发，请先到目标服务核对 |
| 结构化确认提问 | `ask_user` 提出 1 至 4 个单选、多选或补充文本问题（有效期 24 小时），用于在关键分歧处先问清再做 | `POST /proposals/{id}/respond` 提交答案或点「跳过，由助手决定」，也可以用 `/reject` 取消任务；回复会注入原挂起点继续执行 |

- **长文分段编辑与超时续改**：跨章节改长文时，每次提交一段都会记录段号、段名和下一段计划，正式保存后推进一个独立修订。如果中途遇到模型或网关超时，客户端会展示已核实的保存次数、最近位置和下一段提示，点继续后会按文章最新修订接着改。
- **网络异常时的结果核实**：点击确认后如果断网或超时，客户端会按 origin、账号、文档和提案独立保存未决记录，优先用 `GET /api/v1/agent/operations/{operationId}` 查清服务端实际结果，而不是换个操作号重发导致重复写入。

## 派生子 Agent

遇到可以并行拆分的工作（例如同时核对两批文档再汇总差异），主 Agent 会通过 `delegate_tasks` 派生单层只读子 Agent，各自跑完后再由主 Agent 合并答复。完整交互和后端容错设计见[派生子 Agent 设计](designs/agent-subagents.md)。

- **权限交集与配额**：单次分派最多 3 项并行，同一 `goalRevision` 累计最多 9 项（失败或取消后可以重派同一目标），不支持子 Agent 再嵌套派生。单个子任务最多跑 12 轮，超时动态取 300 至 600 秒并受父任务剩余预算限制。子任务只能在父任务权限交集内调用只读工具（`search`、`read_doc`、`read_ref`），不开放写入、外网、MCP 或代码沙箱。产出超过 4,000 字时自动存入执行结果引用（`fullResultRef`），避免静默截断。
- **推轻摘要、按需拉详情**：为了不让主对话被子任务的细碎过程刷屏，主会话 SSE 只同步子任务的角色、状态、当前动作、轮次、耗时和单调 `traceVersion`。主对话中子任务严格位于助手回答正文之前，采用两态静谧呈现：全部完成时默认收起为单行无框静谧时间线（点击可展开）；存在运行中、超时、失败或取消项时自动展开为单一 Native 分组面板（行间 `0.5px` 分隔、裸状态图标、以人类可读 `role` 为主标题，不暴露原始 `goal` 提示词、未渲染 Markdown 或 UUID）。点击子任务行或右侧 `›` 后，桌面右侧工作区「子任务」Tab 或窄屏抽屉才会按需调用 `GET /api/v1/agent/tasks/{id}/delegated/{childId}?afterStep=` 拉取委派指令、传入背景、增量步骤轨迹、关联冻结材料和完整正文。
- **运行中单停**：通过 `POST /api/v1/agent/tasks/{id}/delegated/{childId}/cancel` 可以单独停掉跑偏或卡住的子任务，不影响兄弟子任务和父任务继续汇总；停止父任务则会一起中止仍在运行的子任务。

## 不可变前缀、有界输出与上下文压缩

长任务和多轮对话容易撑满模型上下文窗口。DontsKb Harness v3 遵守严格的 **Append-Only 不可变前缀**（已废弃事后滑窗改写，确保长对话稳态前缀缓存高命中），并将工具目录收敛为 24 个高组合原语按能力条件挂载（12 项常驻核心 `read_doc`/`write_doc`/`edit_doc`/`search`/`read_ref`/`capture`/`manage_doc`/`manage_blog`/`workspace`/`ask_user`/`delegate_tasks`/`manage_schedule`，叠加按配置挂载的 `render_diagram`、5 项沙箱工具 `read_file`/`write_file`/`edit_file`/`execute`/`publish_output`、2 项联网 `web_search`/`web_fetch`、`load_skill`、`memory`、`mcp_discover`/`mcp_call`；零 `reset_equipped_tools` 动态工具切换）：

1. **真实模型窗口与输出上限解析**：在「设置 → 模型服务 → 高级设置」中可以选填 `contextWindowTokens`（范围 `8,192..4,000,000`，显式填写时须大于最大输出 token）与 `maxOutputTokens`。两者留空时服务端均优先查内嵌模型目录 `context-windows.json`（含上下文窗口与权威输出上限），未命中则按模型族推断或回落默认（上下文默认 `500,000`，单次自动输出上限封顶 `65,536`、未知模型回退 `16,384`）。单次回复若仍触及 `MAX_TOKENS`，引擎会执行一次受控自动恢复（断在未闭合结构化富块内时丢弃残缺流并引导转沙箱脚本生成 `outputs/*.html` 交付，断在纯正文时保留前文无缝续写），若仍受阻则落盘截断摘要供「继续执行」避开失忆重试。主动压缩阈值统一设为有效输入窗口的 80%。
2. **产出时有界截断（`BoundedToolOutput`）与图片缩放（`ImageDownscaler`）**：消息写入历史后在触发 L2 压缩前字节级永不修改；通用只读工具在返回前按 UTF-8 码点边界执行 `16 KiB` 截断，材料与网页读取（`read_ref` / `web_fetch`）按 `32 KiB` 分页并附带 `nextOffset` 及不可变材料短期缓存，`execute` 命令输出保留头 `4 KiB` + 尾 `12 KiB`；`read_file` 图片与 `render_diagram` 预览图统一缩放到长边 ≤ `1280px`（目标 ≤ `150 KB`）后作为多模态图片返回。
3. **L2 任务内自动摘要压缩**：主任务每次请求模型前先估算断点上下文大小。非压缩路径内联图片设 16 张迟滞安全上限（超出后批量裁剪回 4 张，避免逐轮滑窗改写破坏前缀缓存）；接近 80% 阈值时，按不可拆散工具调用配对的原子轮次切分，在租约和父任务预算内把较早轮次压成结构化交接摘要并原地写回断点（在压缩边界同步将尾部超出 4 张的旧图替换为文字说明），同时通过执行时间线与当前阶段实时推送 `context_compaction` 的 `running` → `completed` / `failed` / `interrupted` 生命周期状态。如果推理还没吐出可见正文就遇到超窗错误，会自动做一次应急压缩再重试。
4. **手动会话压缩（`/compact`）**：会话空闲且有新的已结束对话时，可在输入框发送 `/compact [保留重点]`（在 `/` 快捷菜单中 `命令 /compact` 置顶于 `技能` 之前，保留重点上限 500 个 Unicode 码点），调用 `POST /api/v1/agent/conversations/{id}/compactions`。服务端经 `ModelReasoningEffortPolicy` 自动将中高思考强度降档后生成交接摘要，在时间线插入默认折叠的 `system/compaction_summary` 分割条，后续新任务和另开分支都从这个锚点起算历史，页面里原有聊天记录和工作集句柄依然保留。

在界面上，Web 和 Flutter 都把环形 `ContextMeter` 表盘放在输入框底栏、模型选择器旁边。表盘以真实模型硬窗口为分母，随快照和 SSE 实时刷新 `contextUsage`，点开后呈现精简只读的左对齐单列遥测浮层（不内嵌表单或高饱和主按钮）：包含各部分占比（系统与工具、压缩摘要、对话历史、工作集、当前任务）、基于已结算 `agent_model_reservations` 跨 `responses` 与 `gemini` 协议聚合的真实 `promptCache` 缓存命中率区块、会话累计用量，以及底部静谧提示 `输入 /compact 压缩较早上下文 ›`（点击自动回填 `/compact ` 并聚焦输入框）。

## 分层记忆与标准 Agent Skills

### 四层记忆

新账号默认开启个人记忆（关闭时不再挂载 `memory` 工具）。你可以直接在聊天里让助手记住、修改或忘掉某条习惯，也可以去「设置 → Agent」查看、编辑、清空或关闭。完整写入条件与静默窗口归并机制见[分层记忆设计](designs/agent-layered-memory.md)。

| 层次 | 存什么、什么时候用 |
| --- | --- |
| 工作记忆 | 留在当前会话里：没有手动压缩锚点时载入最近最多 12 轮完整问答（上限 24,000 字）和再往前最多 10 个任务摘要，并为会话内全部引用对象持久分配单调短句柄（`m1`/`d1`/`c1`/`o1`/`p1`/`t1`，会话内永久固定，服务端在流式与文档编译边界自动展开为权威 UUID 或 `sourceUrl`），同时以紧凑投影注入模型上下文 |
| 情景记忆 | 跨本人其他会话的已结束任务、回答与已登记交付；当你提起以前做过的事，模型按需调用 `memory(action="recall")`（支持 `query`、1–4 组近义 `queries[]` 与 `recentDays` 1–365 天时间窗口，支持仅传 `recentDays` 按近况浏览，最多返回 **8** 条）。后端融合 `pg_trgm` 稀疏路与 `pgvector` 向量稠密路，经 RRF（$k=60$）叠加 30 天时间衰减排序；未配置、关闭或 5 秒超时异常时自动无感降级回 `pg_trgm` + 时间衰减 |
| 语义记忆 | 你表达过的长期偏好和规则正文（直接存提炼后的 `assertion` 规则，最多 500 条生效记忆与 500 条待印证观察，单条上限 1,000 字；每次请求自动注入最近最多 100 条 / 12,000 字，其余可按需调用 `memory(action="list", query=...)` 检索；带 `query` 时自动启用子串稀疏 + `pgvector` RRF 混合检索，未启用或无匹配向量时回退子串筛选）。前后台采用严格阶段隔离：Phase 1 由前台任务内 `memory` 工具（`save` / `correct` / `forget` / `list`）处理显式变更；Phase 2 后台异步回顾（`MemoryReviewWorker`）仅在关联任务彻底离开 `queued`/`running`/`stopping`/`waiting_confirmation` 后启动，且若该任务已在前台写入过记忆则直接跳过，否则结合用户原话与只读助手答复摘要整合成单条内聚记忆。前后台共享 `pgvector` 写时语义去重门控（余弦距离 `<= 0.16` 即相似度 `>= 0.84` 时前台提示改用 `correct` 合并、后台自动跳过，未开启向量检索时静默降级）。无论前台还是后台写入，都会在同事务追加 `memory_updated` SSE 事件并在快照 `memoryUpdates` 中回填实时撤销态，Web 与 Flutter 在对应回合下方展示安静的轻量胶囊（如「已记住 · …」「已自动记住 · …」），点击可查看完整规则正文、一键「撤销」（`DELETE /api/v1/agent/memories/{id}`）或直达「管理记忆」；关闭开关会停止偏好读写、移除 `memory` 工具并停止跨会话召回 |
| 程序性记忆 | 版本化的个人技能（`SKILL.md`）。作品卡片提供「保存为技能」，把成熟做法沉淀下来反复复用 |

启用账号级语义检索后，后台虚拟线程 `MemoryEmbeddingWorker` 每 5 秒轮询（配置保存或测试成功时立即唤醒），按每批最多 16 条异步回填有效个人记忆与最近最多 2,000 条已结束任务（内容或配置指纹变更时自动重算，每分钟清理已撤销记忆旧向量，失败按 30s → 2m → 10m 指数退避且不阻塞聊天）。「设置 → Agent」的长期记忆页同时提供只读语义检索状态条（可一键跳转模型服务）与本地实时搜索栏（`X / 500 条`）。

### 标准 Agent Skills

技能统一采用标准 `SKILL.md`（可附带 `references/*` 与 `scripts/*`），普通对话和 E2B 沙箱任务都能直接使用。

- **管理与导入**：系统内置 4 项只读技能（`builtin:knowledge-synthesis`、`builtin:data-analysis-chart`、`builtin:technical-writing`、`builtin:interactive-visual`），支持按账号开关启用状态。在「设置 → Agent → 技能」可切换表单或原始 `SKILL.md` 编辑，支持上传本地 `.md`（≤ 512 KiB）或 `.zip`（≤ 6 MiB），也支持直接粘贴 GitHub 仓库地址（`owner/repo`、仓库根路径、`/tree/`、`/blob/`）或公开 `.zip`/`SKILL.md` 链接，先用 `/skills/inspect-url` 预览目录再导入。单账号最多建 50 个自定义技能，更新使用 `baseRevision` 防止覆盖。
- **输入区选用、极简 `load_skill` 与激活持久化**：在输入框键入 `/` 可筛选并选中最多 5 个技能随消息提交（`skillIds`）。任务受理时冻结可用技能并在系统提示词注入精简 `<available_skills>`；沙箱冷启只先挂载显式 `pinned` 与本任务已持久化 `activated_skills` 中含附带文件的技能。任务中首次调用 `load_skill(name, path?)` 时一次返回 `SKILL.md` 正文与文件清单；沙箱模式下在返回前同步经 R2 预签名 URL 拉取校验解压到 `/home/user/workspace/skills/<name>/` 并幂等落库 `agent_tasks.activated_skills`，续跑或热复用沙箱自动恢复已激活技能目录。

## 远程 MCP 连接

在「设置 → 连接与授权」或聊天授权卡片里，可以接入 GitHub 官方远程 MCP（`https://api.githubcopilot.com/mcp/`，支持访问令牌和浏览器 OAuth/PKCE）或通过出站安全校验的自定义 HTTPS MCP 服务。详细流程与回调配置见[远程 MCP 连接设计](designs/agent-mcp-connections.md)。

- 凭据按账号加密存在服务端，仅在账号存在 MCP 连接或授权时挂载 `mcp_discover` 与 `mcp_call`；模型通过 `mcp_discover` 按意图查询连接概览与授权工具原生参数 Schema。
- 首次需要连某个服务或扩大仓库权限时，Agent 通过 `mcp_call(mode="request_access")` 在对话框里发起授权并单跳挂起；你确认具体范围后，原任务自动恢复。
- 受信只读工具通过 `mcp_call(mode="query")` 直接查询、16 KiB 有界截断并返回冻结证据；所有外部写入操作走 `mcp_call(mode="action")` 提案确认（或 Bypass 下针对已授权资源的自动派发）。

## 会话定时任务

在对话里直接说“明天下午三点检查发布结果”或“每周五下午六点汇总这周的进展”，主 Agent 会调用 `manage_schedule` 创建单次绝对时间或五段 cron 计划，并在消息旁显示规则、IANA 时区和下次运行时间。你可以接着用自然语言修改，也可以直接在计划回执卡片里编辑、暂停、恢复或取消。

- **离线执行与停机补投**：关掉浏览器或客户端后，服务端会按时把指令投递回原会话，涉及写入的操作仍按投递当时的会话审批与预算规则处理。服务端重启后会补投错过的单次计划；周期计划即使错过多期，也只补投一次然后恢复原有节奏，避免连环堆积。
- **跨会话目录与运行记录**：从 Agent 首页进入「定时任务」可以分页查看所有会话里的计划（`GET /api/v1/agent/schedules`）和每次投递记录（`GET /api/v1/agent/schedules/runs`）。点开一次运行会跳到原会话里的对应任务；界面按设备本地时间显示发生时刻，重复规则保留计划时区。每次定时触发的任务都带有 `scheduleTrigger` 溯源信息。
- **登录绑定与会话容量**：计划绑定创建它的设备登录会话；如果该设备登录到期或被撤销，计划会自动暂停，在新的有效登录下可手动恢复（恢复已过期的单次计划会尽快投递，周期计划从下一个匹配时刻起算）。单个会话达到 100 个任务上限后，需要在新会话重新安排；另开分支只以系统角色继承定时文字，不继承原计划的运行权限。

## 从消息另开对话

在 Web、macOS 或 Android 任意一条消息菜单里点「从这里另开对话」，客户端会带上幂等 `operationId` 和消息锚点调用 `POST /api/v1/agent/conversations/{id}/forks`，把截至该位置的可见对话文字冻结为新会话的 `fork_history`。

- 新会话默认继承源会话的审批模式，在发出第一条追问时把继承文字按原角色装入历史窗口。
- 源会话里的任务执行记录、提案、临时收集授权、附件权限和定时任务都留在原处，不迁移到新分支；创建分支本身不消耗模型请求。

## 按需 E2B 代码沙箱、产物工作台与富视觉表达

代码沙箱没有独立开关，普通问答零沙箱启动；只有任务真正需要读写工作区文件或运行脚本时，服务端才按需拉起远端 E2B 环境。

- **右侧工作台与热保活**：在完整页 `/agent` 中，点击文件、审阅入口或顶栏按钮可打开右侧工作台（桌面分栏、窄屏独立面板），通过 `GET /api/v1/agent/tasks/{id}/workspace` 按需加载「产物」「文件」「终端」三个视图。产物支持 HTML 隔离预览（`sandbox="allow-scripts"`、`referrerPolicy="no-referrer"`）、常见图片与惰性 SVG 缩放、Markdown、有界 CSV/TSV 表格与代码高亮，底部可直接下载、复制、发起「修改这版 / 质量返工重写」或「写入文章」。任务正常结束、等待审批暂停或模型请求超时（且沙箱健康）时，同会话且配置未变的 E2B 实例最多热保活 3–5 分钟（单账号单槽），减少连续追问与续跑的冷启动耗时。
- **沙箱文章桥与离线高分渲染**：上传到任务的本地文件（单文件 ≤ 6 MiB、每任务 ≤ 5 个）和冻结材料会在首次沙箱 I/O 前静默同步投影到只读 `inputs/`；沙箱工具收敛为 `read_file`（自动识别图片并缩放为多模态预览）、`write_file`、`edit_file`、`execute` 与 `publish_output`，检查点降频至回合批次结束单次增量打包并同步 `outputs/`。`read_doc` 的 `outline` 模式默认仅返回顶层块并支持 `parentBlockId` 下钻，`block` 模式按需加载 `htmlEmbed`、`diagram`（DrawIO）、可读文本 `attachment` 源码及视觉模型下的 `assetImage` 缩放预览；答复与文档链接支持将已读/已编辑的 `m<n>`、`d<n>`、`c<n>` 短句柄统一展开为带已读证据的 `dontskb-material:<uuid>`。配置 E2B 时提供按需 `render_diagram` 工具（优先复用任务当前活跃沙箱，单次渲染隔离临时路径且暖沙箱瞬时环境失败时单次降级至临时沙箱而不毒化主沙箱，按真实 `viewBox` + 2x DPI 输出高清 Mermaid/draw.io/HTML 预览并按需上传永久私有资产），`write_doc`/`edit_doc` 引用已发布 `outputs/` 图片零沙箱直读资产，且自动转换 `[来源](dontskb-material:<id>)` 为已核验原始 `sourceUrl`。具体镜像、预算与安全约束见[E2B 代码沙箱](../backend/docs/features/agent-sandbox.md)与[原生语义与作品准备](../backend/docs/features/agent-rich-content.md)。
- **双层生成式 UI（对话与文档富视觉表达）**：聊天回复与文章正文同等原生渲染 `Mermaid`、GFM 表格、`> [!NOTE|TIP|WARNING]` 提示块，以及受控可视化代码块（`dontskb-chart`、`dontskb-metrics`、`dontskb-timeline`、`dontskb-tabs`、`dontskb-mindmap`），且 `NativeMarkdownImport` 已支持中文全角标点紧邻 `**粗体**` 正确解析（具体结构见[内容契约](content-contracts.md#受控可视化块与-github-提示块导入)）。对于滑块、模拟器、公式计算器等轻量交互微件，助手可在聊天回复中直接输出自包含无外链 HTML+CSS+JS 的 `dontskb-widget` 代码块，由客户端在隔离沙箱内注入语义主题变量（`--kb-*`）并自动测高内联渲染；首次或复杂微件制作可按需加载内置技能 `builtin:interactive-visual`，整页多面板仪表盘则继续写入沙箱 `outputs/*.html` 并通过 `publish_output` 交付工作台。客户端同时提供 `/` 视觉快捷命令与消息一键「转为图解」入口，方便按需将文字回答转为可视化表达。

## 模型与工具服务设置

- **两层模型服务（对话模型 + 向量模型复用服务商）与归档保护**：在「设置 → 模型服务」中，顶部「默认模型」同时承载能力分配层的 **对话模型** 与 **向量模型（语义检索）**，底部保持唯一的 **服务商** 连接与凭据层（`/model-providers`）。OpenAI Responses 与 Google Gemini 服务商下可维护多个独立对话模型档案（`/model-profiles`），分别设置模型标识、显示名、图片能力、推理摘要开关（`reasoningSummary`，Responses 与支持思考的 Gemini 均支持配置，新建 Gemini 思考档案默认开启以流式输出 `thought` 保活并避免网关首包超时）、默认思考强度与可选自定义档位、最大输出 token（留空自动 16,384）和可选上下文窗口。账号级语义检索配置（`GET/PUT /api/v1/agent/embedding-settings` 与 `POST /api/v1/agent/embedding-settings/test`）直接引用下方非归档服务商，仅需配置开关、向量模型名与可选输出维度（64–4000，留空使用原生维度），**不重复维护第二套 API Key / Base URL / 代理表单**：`responses` 服务商自动调用 OpenAI 兼容 `/embeddings`（其中目标为官方 `api.openai.com` 且开启 `useProxy` 时同样经出站代理转发），`gemini` 服务商自动调用原生 `embedContent` / `batchEmbedContents` 并继承其 `useProxy` 设置，所有出站调用均受 `OutboundTargetPolicy` SSRF 校验与 DNS 钉扎保护；归档服务商时若正被启用中的语义检索引用，服务端会拦截归档（与「需先归档服务商下模型档案」一致）。账号默认对话模型只用于新会话；已有会话通过输入区统一的「模型 + 思考强度」选择器切换模型（`/conversations/{id}/model`）和会话级思考强度（`PUT /api/v1/agent/conversations/{id}/reasoning-effort`，广播 `reasoning_effort_changed` SSE，传 `null` 恢复跟随模型默认，不改写正在运行任务的冻结绑定）。
- **思考强度策略与 Gemini 原生适配**：服务端由 `ModelReasoningEffortPolicy` 执行三级解析（档案显式配置 → 已知推理模型族自动推断 → 非推理/未知模型返回空档位，零手工配置即可用），并原生适配 Google Gemini `ThinkingConfig`（`includeThoughts(true)` 思考流保活；Gemini 3+/4+ 使用 `thinkingLevel`，Gemini 2.5 系列映射为 `thinkingBudget` 整数预算）；当模型流尚未吐出任何分片就遇 524/502/503/429 或连接超时时，自动以全新 `requestId` 最多退避重试 2 次。输入区不新增独立强度胶囊，而是在模型按钮以 `模型 · 档位` 紧凑呈现，并在模型弹层底部固定 `思考强度` 分段控件一站式切换（非推理模型自动隐藏）。
- **工具服务与出站代理**：在「设置 → 连接与授权」配置 Tavily（联网搜索与网页提取）、E2B（API Key、模板和默认关闭的「允许沙箱访问公网」开关 `allowInternet`），以及账号级出站代理（`outbound_proxy`，通过自托管 [ops/cf-proxy](../ops/cf-proxy/src/index.ts) 中继受控外部请求；仅 Gemini 服务商与目标精确为官方 `api.openai.com` 的 Responses 服务商可单独启用代理，其他 OpenAI 兼容服务商与 R2/S3 走直连）。所有 API Key 在服务端加密保存且不回显，修改端点或协议时需重新输入密钥。
- **执行额度**：通过 `/execution-settings` 在部署上限内调整后续预算轮次的主动执行时长、模型请求数、工具调用数和输出 token 预留上限，默认值与服务端护栏见[后端 Agent 运行实现](../backend/docs/agent-runtime.md)。
- **服务端可观测性（可选）**：部署环境配置 Langfuse Cloud（`LANGFUSE_BASE_URL` / `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY`）后，后端通过独立受管 OpenTelemetry SDK 异步直连 OTLP v4 上报主/子 Agent、工具调用、上下文压缩及后台模型调用的完整追踪与互斥 Token 分桶；未配置或导出异常时静默降级，不阻断对话与任务执行。

## 公开 HTTP API 与 SSE 事件协议

所有公开接口均位于 `/api/v1/agent` 前缀下，使用 opaque Bearer 鉴权和统一的 `{code, desc, data}` JSON 包装。完整字段与错误定义以服务端 [openapi.yaml](../backend/backend-app/src/main/resources/static/openapi.yaml) 及镜像 [backend-openapi.yaml](../packages/api-client/backend-openapi.yaml) 为准。

### 核心接口速查

| 分组 | 端点（`/api/v1/agent` 前缀） | 用途 |
| --- | --- | --- |
| 会话与消息 | `GET/POST /conversations`、`PUT /conversations/{id}/title`、`GET /conversations/{id}/snapshot`、`POST /conversations/{id}/messages` | 会话列表（含 `attention`）、幂等创建、重命名（推送 `title_changed`）、一致快照（含 `contextUsage`、`memoryUpdates`）与统一消息受理 |
| 审批、压缩与分支 | `GET/PUT /approval-settings`、`PUT /conversations/{id}/approval-mode`、`POST /conversations/{id}/compactions`、`POST /conversations/{id}/forks` | 账号默认审批策略、单会话切换模式、手动上下文压缩与另开对话 |
| 任务控制与明细 | `PATCH /tasks/{id}`、`POST /tasks/{id}/queue-action`、`POST /tasks/{id}/cancel`、`GET /tasks/{id}/messages`、`GET /tasks/{id}/materials/{materialId}`、`GET /tasks/{id}/workspace` | 队列编辑/移除/补充、停止任务、按固定序列读历史消息、冻结材料分页与工作区聚合 |
| 执行项、引用与子任务 | `GET /conversations/{id}/references`、`GET /context-documents`、`GET /tasks/{id}/execution-items`、`GET /tasks/{id}/execution-items/{itemId}`、`GET /tasks/{id}/delegated/{childId}`、`POST /tasks/{id}/delegated/{childId}/cancel` | 工作引用检索、可选上下文文章、执行时间线摘要/详情、子任务按需详情与单停 |
| 提案与回执核实 | `GET /proposals/{id}`、`POST /proposals/{id}/confirm`、`POST /proposals/{id}/respond`、`POST /proposals/{id}/authorize-mcp`、`POST /proposals/{id}/reject`、`GET /operations/{operationId}` | 查看完整候选与回执、确认写入、回复提问、授权 MCP、拒绝与按操作号核实结果 |
| 定时任务 | `GET /schedules`、`GET /schedules/runs`、`GET /conversations/{id}/schedules`、`POST /conversations/{id}/schedules/{scheduleId}/changes` | 跨会话计划目录与运行历史、单会话计划查询与编辑/暂停/恢复/取消 |
| 记忆与收集授权 | `GET/DELETE /memories`、`PATCH/DELETE /memories/{id}`、`GET/PUT /memory-settings`、`GET/PUT /embedding-settings`、`POST /embedding-settings/test`、`GET/POST /conversations/{id}/capture-grants`、`DELETE /capture-grants/{id}` | 个人长期记忆管理与开关、语义检索 Embedding 配置/进度/连通测试、会话级临时收集授权 |
| 技能管理 | `GET/POST /skills`、`GET/PUT/DELETE /skills/{id}`、`PATCH /skills/{id}/enabled`、`POST /skills/import`、`POST /skills/inspect-url`、`POST /skills/import-url` | 内置与自定义 `SKILL.md` 管理、启停、本地包导入与远程 URL/GitHub 预览导入 |
| MCP 连接与授权 | `GET /connection-options`、`GET/POST /connections`、`POST /connections/{id}/probe`、`POST /connections/{id}/oauth/start`、`GET /mcp/oauth/callback`、`DELETE /connections/{id}`、`GET /connections/{id}/grants`、`DELETE /connection-grants/{id}` | 远程 MCP 目录、连通探测、OAuth 授权与资源授权撤销 |
| 模型、服务与额度 | `GET/POST /model-providers`、`PUT /model-providers/{providerId}`、`POST /model-providers/{providerId}/archive`、`GET/POST /model-profiles`、`PUT /model-profiles/{profileId}`、`PUT /model-profiles/default`、`POST /model-profiles/{profileId}/archive`、`GET/PUT /conversations/{conversation}/model`、`PUT /conversations/{id}/reasoning-effort`、`GET/PUT /service-settings/{provider}`、`GET/PUT /execution-settings`、`GET /sandbox/capabilities` | 服务商与模型档案、会话模型与思考强度覆盖、Tavily/E2B/出站代理设置、执行额度与沙箱就绪状态 |
| 事件流 | `GET /conversations/{id}/events?after=…` | authenticated fetch SSE 增量订阅 |

### SSE 增量协议（`schemaVersion: 2`）

客户端先调用 `GET /conversations/{id}/snapshot` 拿到一致快照和基准 `sequence`，再通过 authenticated fetch 订阅 `GET /conversations/{id}/events?after=<sequence>`。鉴权凭据只放在请求头，不放进 URL。

- **事件白名单**：
  - 核心会话事件（13 类）：`message`、`schedule_changed`、`approval_mode_changed`、`reasoning_effort_changed`、`delivery`、`task`、`activity`、`message_delta`、`thinking_delta`、`message_closed`、`approval`、`result`、`error`。其中 `message`、`schedule_changed`、`approval_mode_changed` 与 `reasoning_effort_changed` 允许 `taskId` 为空。
  - 沙箱工作区事件（4 类）：`sandbox_state`、`workspace_checkpointed`、`workspace_output`、`sandbox_command`。
- **序列与重同步**：同一会话的所有事件共享单调递增 `sequence`。客户端按 `sequence` 去重；如果出现序列缺口、协议版本不是 `2`，或收到 `409`（游标超出 7 天增量保留窗口或指向未来序列），客户端会重新拉取完整快照再续连。Flutter 端遇到尚未认识的未来事件类型会直接跳过，避免触发反复重连。
- **心跳与连接护栏**：服务端响应显式关闭代理缓冲（`Cache-Control: no-cache, no-transform`、`X-Accel-Buffering: no`），空闲建连时立即发出一帧心跳避免经过代理时首包卡住；随后每 15 秒发送保活并在 24 秒主动轮换连接。客户端配有 30 秒无数据看门狗和指数退避重连，遇到 `401/403/404` 立即停连。

## 前端接入与验证入口

- **前端交互与代码结构**：Web 与 Flutter 的页面布局、Cuelark 组件、上下文表盘、草稿持久化与超时护栏见[Agent 工作区](agent-frontend.md)。
- **后端集成与场景验收**：准备好 Java 构建和隔离容器环境后，在仓库根目录运行 `python3 backend/scripts/test_agent.py --client-root "$PWD"`（可按需加 `--scenario rich-content`、`memory`、`memory-consolidation`、`history`、`github-mcp` 等场景），详见[后端测试说明](../backend/docs/testing.md)。
- **Web 前端 E2E 回归**：`apps/web/tests/e2e/redesign/` 包含 `agent.spec.ts`、`agent-workspace.spec.ts` 和 `agent-bypass.spec.ts` 等 Playwright 隔离用例（全 Mock `/api/**`，无需真实模型或账号），按常规本地开发流（默认 `http://localhost:5173`）运行，详见[测试与环境说明](testing-and-environments.md)。
- **跨端验收与真机边界**：Web/Flutter 联调验收脚本见[Agent 工作区](agent-frontend.md#复现跨端验收)。浏览器窄屏模拟和合成模型不能替代真机物理输入法、移动端软键盘或真实外部服务连通性验收。
