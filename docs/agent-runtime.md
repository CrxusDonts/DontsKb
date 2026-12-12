# Agent 消息、任务与事件参考

[文档](README.md) / [个人 Agent](internal-agent.md) / 跨端协议

第一次读协议，先看[一次 Agent 改稿，前后端怎样配合](agent-protocol.md)。它按发生顺序解释从发消息到审批、保存和恢复的全过程。本文用于查[接口和事件](#公开-http-api-与-sse-事件协议)、各项操作的参数与例外。

[从一次改稿读源码](internal-agent.md#一次改稿经过哪些代码) · [Web 与 Flutter](agent-frontend.md) · [Java 执行引擎](../backend/docs/agent-runtime.md) · [OpenAPI](../backend/backend-app/src/main/resources/static/openapi.yaml)

- [工具契约审计](designs/agent-tool-contract-audit.md) · [派生子 Agent](designs/agent-subagents.md) · [上下文压缩](designs/agent-context-compaction.md) · [分层记忆](designs/agent-layered-memory.md) · [远程 MCP 连接](designs/agent-mcp-connections.md) · [执行过程交互](designs/agent-execution-panel.md)
- [原生语义与作品准备](../backend/docs/features/agent-rich-content.md) · [E2B 代码沙箱](../backend/docs/features/agent-sandbox.md)

## 统一任务入口与执行主链路

向 `POST /api/v1/agent/conversations/{id}/messages` 提交消息。重试同一次提交时复用 `operationId` 和请求内容。新任务的用户消息和排队记录在同一事务写入。HTTP 200 表示受理成功，执行结果要看任务状态与交付回执。

### 消息受理、排队与补充引导

| `action` | 服务端处理 | 客户端关注点 |
| --- | --- | --- |
| `auto` / `new_task` | 创建任务，普通新任务返回 `task_created` | 同会话已有活动任务时，新任务可能停留在 `queued` |
| `steer` | 给当前任务补充文字，推进目标修订 | 旧提案可能失效，继续观察原任务 |
| `resume` | 在允许恢复时创建新的预算轮次 | 按服务端 `canResume` 显示入口 |
| `status_query` | 返回 `status_reply`，不排队、不消耗模型预算 | 状态消息的 `linkedTaskId` 可为空 |

- **可附带的结构化输入**：发送时可以携带 `contextRefs`（用 `@` 选中的已保存文章、收集卡片或历史产物，页面和卡片合计最多 5 项）、版本化的 `targetRef` + `rework`（针对某版产物定向修改或返工）、`documentDraft`（把产物转为新建或插入文章的草稿请求）、`executionInputs.inputAssetIds`（本地上传附件，单文件最多 6 MiB、每任务最多 5 个）、`skillIds`（输入 `/` 选中的技能，最多 5 项），以及固定工作流参数（卡片整理 `organize_capture` 与改图 `replace_article_diagram`）。
- **防止前后端状态错位**：请求可附带 `expectedApprovalMode` 与 `expectedSelectionRevision`。如果发送瞬间另一端刚切过审批模式或模型，服务端返回 `409 operation_conflict`，客户端保留输入草稿让用户确认后再发。
- **草稿、排队、补充与停止**：
  - 首页和「新对话」共用一份本地草稿，发出第一条消息时才建立服务端会话；本地回显按 `operationId` 与服务端回执合并，避免重复上屏。
  - 当前任务还在跑时继续发送，新消息会排在输入框上方的队列里，等待期间可以直接改文字（`PATCH /tasks/{id}`）或移出队列（`POST /tasks/{id}/queue-action`）。
  - 如果想调整当前回答的方向，输入纯文字后点「补充到当前任务」（或把排队中的纯文字转为补充），服务端会沿用已有资料和预算推进 `goalRevision`，并撤销尚未生效的旧提案。带附件、引用或指定技能的消息会保留为独立任务，避免丢掉这些输入。
  - 停止任务（`POST /tasks/{id}/cancel`）先进入 `stopping`，等后台确认中止后转为 `cancelled`；关掉标签页或断网只是停止监听，不会中断后台执行。
  - 若任务因服务重启中断（`blocked/execution_interrupted`）或达到执行预算上限（`agent_budget_exhausted`），已收集的材料、进度和回执都会保留。客户端根据服务端的 `canResume` 显示「继续任务」，用户点击后才开启新的预算轮次。

### 修改最近一次消息

在同一个发送接口成对提交 `replaceTaskId` 和 `replaceTaskRevision`，动作只能选 `auto` 或 `new_task`。服务端持有会话锁检查以下条件。

- 目标是最近一轮普通任务，状态为 `completed`、`blocked`、`cancelled` 或 `waiting_confirmation`，排除定时任务与固定工作流。
- 没有其他活动或排队任务，之后没有独立消息或压缩锚点，也没有执行中、结果未知的外部写入或未知交付。
- 会话最多保留 100 个未被替换的任务。一次替换净增 0 个可见任务，底层任务行数上限为 300。

成功后返回 `resolution = task_replaced` 和 `supersededTaskId`。旧任务事件中的 `supersededByTaskId` 指向新任务。客户端收起旧一轮的消息、任务和记忆更新，继续消费新消息与任务事件。若原任务仍在等确认，服务端先取消它，作废挂起提案。未手动命名的首轮被替换时可重新自动命名。

被替换的历史退出后续上下文、分支、情景检索和沙箱复用。**已完成的写入仍然有效**，包括文章、计划和记忆。

### 引用依据、会话提示与定位

回答里的 `dontskb-material:` 指向本次任务的证据材料。`dontskb-ref:doc:<documentId>`、`dontskb-ref:capture:<captureId>` 和 `dontskb-ref:output:<taskId>/<outputId>` 则是可打开的对象。客户端按规范化后的标识跳转，避免把模型写出的临时句柄当成有效链接。

- **消息快照与来源核验**：用户发出的消息会记住当时附带的文章标题和用途；点开文章时客户端仍先校验当前访问权限。回答下方的参考来源只列出本轮真正读过的冻结材料。通用任务结束前会核对回答里的材料引用，如果发现模型漏读了来源，会尝试在任务内补读一次；若旧候选答复被撤回，客户端收到带 `discarded: true` 的 `message_closed` 事件后会将其隐藏。
- **会话目录与 `attention` 提示**：`GET /api/v1/agent/conversations` 返回最近 50 个本人会话，按本地日期（今天、昨天、过去 7 天、更早）分组并支持按标题搜索。每个会话只通过 `attention` 列出具体需要留意的入口：正在排队、运行或停止中的任务，以及当前目标修订下未过期且等待用户决定的 `pending` 提案（`executing` 和 `unknown` 不算待确认）。
- **标题生成、重命名与深链定位**：新会话首条消息会先清洗 Markdown/链接后截取不超过 36 个 Unicode 码点作为即时占位标题；非派生会话在首轮任务完成后若仍未手动命名，服务端异步触发一次性低思考轻量模型调用生成 6–18 字精炼标题，原子写入（`WHERE NOT title_manually_set`）并通过 `title_changed` SSE 事件实时同步各端侧栏与标题栏。`PUT /api/v1/agent/conversations/{id}/title` 支持把已保存会话改名为 1 至 80 个 Unicode 码点（同样推送 `title_changed`），后续自动命名或消息不会覆盖手动标题。Web 通过 `/agent?c=<conversationId>&task=<taskId>&proposal=<proposalId>` 定位到指定任务或提案；跳转后只聚焦内容区域，不会把焦点放到写入按钮上，防止误触确认。

## Agent 怎么选取阅读范围

问「PiAgent 是怎么分层的」时，搜索结果提供会话内可直接使用的短句柄。Agent 可以先看主笔记的概览，需要时只读对应章节或关键词附近的片段。若笔记足以解释分层，回答应交代依据。用户要求修改时，Agent 可沿用同一短句柄和读到的版本提交修改。遇到版本冲突要重新读取。确认上游最新版本则需要能反映当前状态的来源。详见[检索和分段阅读示例](../backend/docs/features/agent-prompts.md#从搜索结果读到一段正文)。

## 为什么进度里会出现“发现工具”

问“PiAgent 是怎么分层的”，Agent 可以直接搜索、读笔记、给出判断。问“工作区有几篇文章，收集箱有多少张卡片”，它要查两个地方。Agent 可以一次找到文章管理和收集箱工具，再分别查目录与卡片统计。

开启语义检索后，按用途发现工具时也会将查询和内置工具摘要发给你配置的向量模型。外部服务的工具目录只在服务端匹配。

进度里的“发现工具”只表示拿到了调用说明。若此时停止任务，不能把加载记录当成已查到数量或已修改数据的证据。选择“本次只读”后，加载的工具也只提供查询操作。要回顾这段对话最近引用过的资料，可以直接请 Agent 列出会话引用，无需提供搜索词。详见[一次盘点的工具轨迹](../backend/docs/features/agent-prompts.md#管理工具怎样按需加载)。

## 任务只读与交付清单

在 Web 或 Flutter 输入框的「＋」中选择「本次只读」，可以先请 Agent 评审文章或查阅资料。普通发送只约束新任务。想收紧正在执行或等待审批的任务，选择补充到当前任务，并以「任务只读」标记确认生效。只读任务后续不能恢复写入，需要写入时另开任务。

| 约束 | 服务端如何执行 |
| --- | --- |
| `executionInputs.readOnly` | 按允许名单开放查询，混合工具逐动作检查。禁止创建提案、写入、发布、命令、渲染、MCP、委派、定时任务和记忆更新。即使会话选择了 Bypass 也一样。会话、查阅材料、执行进度与审计仍然会保存 |
| `executionInputs.deliveries` | 新任务按指定文档与基准版本、新建文章或文件路径分别核验。用户指定项必选，模型不能删除。缺项时保留已证实的结果 |
| 普通聊天 | 模型自行决定执行步骤。服务端根据实际提案、回执和发布记录展示结果。仅提到文件名或引用一条命令不会生成验收项 |

两种用户约束互斥，也不能与专用工作流、文章草稿或返工组合。仅在文字中写“别修改”依赖模型理解。需要强制限制时使用开关。参见[两组请求示例](agent-protocol.md#同一份调研两种不同的要求)。

例如，附上 `gateway.csv`，选择「本次只读」并问“哪条路由最慢”。Agent 可按本次附件清单读取 CSV 并直接回答，无需启动沙箱。若文件只能通过运行程序解析，任务仍保持只读，不能执行命令。附件的读取范围见[任务输入](../backend/docs/features/agent-sandbox.md#只读任务怎样读附件)。

## 审批模式、提案体系与 Bypass 恢复

Agent 不能跳过服务端直接改写你的知识库。凡是涉及正式文章、收集卡片或外部服务的写入，都会先生成一份不可变的提案记录（`agent_proposals`），真正提交后才会产出权威操作回执（`OperationReceipt`）。

### 默认审批与 Bypass 免审批

审批模式只有两档：`default`（默认审批）和 `bypass`（Bypass 免审批），按三个层级逐级生效：

| 层级 | 接口与持久化位置 | 生效范围 |
| --- | --- | --- |
| 账号默认 | `GET/PUT /api/v1/agent/approval-settings`（带 `operationId` 与 `baseRevision` 乐观锁） | 只影响之后新建的会话，不改动已有会话 |
| 会话当前 | `PUT /api/v1/agent/conversations/{id}/approval-mode`（广播 `approval_mode_changed` SSE） | 只影响之后新提交或定时触发的任务；建会话时可用 `initialApprovalMode` 覆写，另开分支继承源会话模式 |
| 任务冻结 | 入队时冻结进任务 `CapabilitySnapshot.approvalMode` | 在途任务、审批恢复与补充引导期间始终沿用该值 |

- **Bypass 如何自动落库并兜底**：当任务冻结为 `bypass` 模式时，已获授权范围内的文章新建/修改（`write_doc`/`edit_doc`，含卡片整理 `organize_capture` 与改图 `replace_article_diagram`）、系统领域可逆写操作（`capture`/`manage_doc`/`workspace` 及 `manage_blog` 中的 `unpublish`/`update_meta`/`share_revoke`）以及已授权资源的外部 MCP 写入（`mcp_call(mode="action")`），都会跳过人工确认等待，在单次工具调用内直接生成带 `autoApproved: true` 标记的不可变提案，再按常规归属与修订号校验提交正式事务并返回权威 `applied` 回执。
- **改后一键恢复（Checkpoint）**：Bypass 模式下自动完成的已有文章编辑（`autoApproved && baseRevision >= 1`），在前端会显示为 Checkpoint 卡片。你可以随时点「查看变更」核对差异，或点「恢复改前」（调用 `POST /api/v1/documents/{id}/versions/{revision}/restore`，路径取改前修订，请求体带上核对过的当前修订，见[恢复示例](document-save.md#版本选错了怎么退回去)；如果文章之后又被手工改过，服务端会返回 `409` 提示冲突，不会硬覆盖新内容）。
- **Bypass 也不会跳过的五类停顿**：`ask_user` 结构化澄清提问、`mcp_call(mode="request_access")` 首次接入或扩大外部服务范围、**高敏对外公开系统操作（`manage_blog` 的 `publish` 公开发布博客与 `share_create` 创建对外分享链接，均标记 `requiresExplicitApproval: true`）**、文档修订冲突（`conflicted`），以及已发出但结果不明的外部写入（`unknown`）。这些场景涉及对外公开、额外授权或数据分歧，必须交由人来决定。

### 提案与确认语义

| 提案类型 | 触发场景与界面预览 | 决策接口与关键约束 |
| --- | --- | --- |
| 文章新建 / 修改 | `write_doc` / `edit_doc`（无状态直写内核编译并校验后单跳 `ToolSuspendException` 挂起）；卡片先展示最多 12 行增删差异预览，可展开全文或切换原生只读视图，并显示基准修订、转换告警和有效期。修改覆盖文字、列表、表格、内嵌 HTML/Mermaid/draw.io 作品与沙箱图片；审批中的 HTML 默认暂停，由用户手动开启隔离预览 | `POST /proposals/{id}/confirm`（传 `digest` 与 `operationId`）或 `/reject`。确认前客户端检查本机草稿并协调编辑器保存；服务端复用 `KnowledgeEditApi` 在同一事务里校验修订号、写历史和更新投影。若文章期间已有新修订，保留原提案并标出冲突，不自动合并 |
| 通用系统操作（`system_action`） | `capture`、`manage_doc`、`manage_blog`、`workspace` 的写操作；通过 `ProposalDetail.systemAction` 展示领域标签、中文标题、风险等级（`low`/`medium`/`high`）、目标对象链接及字段级 `before -> after` 变更清单 | `POST /proposals/{id}/confirm` 或 `/reject`。可逆内部写操作支持 Bypass 自动批准执行并回传 `OperationReceipt`；高敏对外操作（`publish`、`share_create`）带 `requiresExplicitApproval: true`，任何模式下均强制暂停等待人工确认。严禁暴露永久物理删除、认证/会话、密钥/代理或审批模式切换 |
| 外部 MCP 写入 / 接入授权 | `mcp_call(mode="action")` 展示连接名、工具名、风险标签与完整 JSON 参数；`mcp_call(mode="request_access")` 写明用途与建议范围（GitHub 精确到仓库，自定义服务明确说明授权整条连接） | 外部写入走 `/confirm` 或 `/reject`；接入授权走 `POST /proposals/{id}/authorize-mcp` 或 `/reject`。若请求已发往外部服务但丢失响应，提案转为 `unknown`，系统停止自动重发，请先到目标服务核对 |
| 结构化确认提问 | `ask_user` 提出 1 至 4 个单选、多选或补充文本问题（有效期 24 小时），用于在关键分歧处先问清再做 | `POST /proposals/{id}/respond` 提交答案或点「跳过，由助手决定」，也可以用 `/reject` 取消任务；回复会注入原挂起点继续执行 |

- **长文分段编辑与超时续改**：跨章节改长文时，每次提交一段都会记录段号、段名和下一段计划，正式保存后推进一个独立修订。如果中途遇到模型或网关超时，客户端会展示已核实的保存次数、最近位置和下一段提示，点继续后会按文章最新修订接着改。
- **网络异常时的结果核实**：点击确认后如果断网或超时，客户端会按 origin、账号、文档和提案独立保存未决记录，优先用 `GET /api/v1/agent/operations/{operationId}` 查清服务端实际结果，而不是换个操作号重发导致重复写入。

## 派生子 Agent

遇到可以并行拆分的工作（例如同时核对两批文档再汇总差异），主 Agent 会通过 `delegate_tasks` 派生单层只读子 Agent，各自跑完后再由主 Agent 合并答复。完整交互和后端容错设计见[派生子 Agent 设计](designs/agent-subagents.md)。

- **执行限制**。单次分派最多并行 3 项，同一 `goalRevision` 累计最多 9 项，失败或取消后可重派。每项最多 12 轮，计算出的 300 至 600 秒超时还要受父任务剩余预算限制。
- **只读范围**。子任务只可使用 `search`、`read_doc`、`read_ref` 与父任务权限的交集。禁止写入、联网、MCP、沙箱和再次派生。
- **按需读取**。主会话只推送角色、状态、当前动作、轮次、耗时和 `traceVersion` 等摘要。展开时按 `GET /tasks/{id}/delegated/{childId}?afterStep={n}` 取步骤和结果。超过 4,000 字时查看 `truncated` 和可用的 `fullResultRef`。
- **停止**。`POST /tasks/{id}/delegated/{childId}/cancel` 只停止指定子任务。停止父任务会一起中止仍在运行的子任务。

## 上下文窗口与压缩

[上下文压缩机制](designs/agent-context-compaction.md)介绍窗口公式、工具输出限制、图片和摘要的保留规则。客户端主要处理三个信号。

| 信号 | 含义与展示 |
| --- | --- |
| `contextUsage` | 以 `meterMaxTokens` 为表盘分母，显示当前占用、累计用量和 `promptCache` 等信息。用量来自已结算的 `agent_model_calls`，未结算的记录不能当作零消耗。 |
| 执行项 `context_compaction` | 任务内自动摘要会经历 `running` 和 `completed`、`failed` 或 `interrupted`。进度属于当前任务。 |
| 系统消息 `compaction_summary` | 手动压缩成功后，时间线保留可展开的摘要。通过 `POST /conversations/{id}/compactions` 提交，可选 `instruction` 最多 500 个 Unicode 码点。 |

模型达到单次输出上限 `MAX_TOKENS` 时，引擎还可以尝试一次恢复。纯正文可保留前文续写，未闭合的结构化内容可能被撤回并转向文件交付。仍然受阻时，按任务状态决定能否继续执行。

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

- 凭据按账号加密存在服务端，账号存在 MCP 连接或授权后，Agent 可以用 `tool_search` 按用途或名称查看已授权工具，再用 `mcp_call` 执行。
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

在「设置 → 模型服务」保存服务商的协议、地址和密钥，再创建模型档案。同一服务商可供多个对话模型和语义检索复用。归档前先归档所属模型，并解除已启用的语义检索对它的引用。密钥不回显，更换服务地址或协议时需要重新填写。[查看服务端配置规则](../backend/docs/features/model-settings.md)

| 要调整什么 | 接口与生效范围 |
| --- | --- |
| 新会话默认模型 | `PUT /model-profiles/default`。已有会话单独使用 `/conversations/{conversation}/model` 切换，正在运行的任务保留原有绑定。 |
| 思考强度 | `PUT /conversations/{id}/reasoning-effort`。传 `null` 恢复跟随档案。服务端先取显式配置，再尝试按模型族推断。收到 `reasoning_effort_changed` 时更新会话显示。 |
| 生成与上下文上限 | 模型档案中可设置 `maxOutputTokens` 和 `contextWindowTokens`。输出留空按目录推断，自动上限 65,536，未知模型回退 16,384。上下文详见[窗口策略](designs/agent-context-compaction.md)。 |
| 语义检索 | `GET/PUT /embedding-settings` 与 `POST /embedding-settings/test`。引用未归档的服务商，指定向量模型。维度可填 64–4,000，留空使用原生维度。Responses 服务使用 `/embeddings`，Gemini 使用 `embedContent` 或 `batchEmbedContents`。 |
| 工具与联网 | 「设置 → 连接与授权」中的 Tavily、E2B 与出站代理对应 `/service-settings/{provider}`。沙箱的 `allowInternet` 默认关闭。模型代理可用于 Gemini 和目标为 `api.openai.com` 的 Responses 服务。 |

Gemini 适配器按模型系列使用 `thinkingLevel` 或 `thinkingBudget`。模型流尚未返回分片时，遇到可重试的网关错误、限流或连接超时，服务端可以用新请求 ID 退避重试，最多两次。

- **执行额度**：通过 `/execution-settings` 在部署上限内调整后续预算轮次的主动执行时长、模型请求数、工具调用数和输出 token 预留上限，默认值与服务端护栏见[后端 Agent 运行实现](../backend/docs/agent-runtime.md)。
- **服务端可观测性（可选）**：部署环境配置 Langfuse Cloud（`LANGFUSE_BASE_URL` / `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY`）后，后端通过独立受管 OpenTelemetry SDK 异步直连 OTLP v4 上报主/子 Agent、工具调用、上下文压缩及后台模型调用的完整追踪与互斥 Token 分桶；未配置或导出异常时静默降级，不阻断对话与任务执行。

## 公开 HTTP API 与 SSE 事件协议

下表省略 `/api/v1/agent` 前缀。常规业务请求使用 opaque Bearer，JSON 响应包装为 `{code, desc, data}`。事件流返回 SSE，浏览器里的 MCP OAuth 回调凭一次性 `state` 完成授权并返回 HTML。字段与错误定义见服务端 [OpenAPI](../backend/backend-app/src/main/resources/static/openapi.yaml) 与[客户端镜像](../packages/api-client/backend-openapi.yaml)。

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
| 技能管理 | `GET/POST /skills`、`GET/PUT/DELETE /skills/{id}`、`GET /skills/{id}/files`、`PATCH /skills/{id}/enabled`、`POST /skills/import`、`POST /skills/inspect-url`、`POST /skills/import-url` | 内置与自定义 `SKILL.md` 管理、启停、本地包导入与远程 URL/GitHub 预览导入 |
| MCP 连接与授权 | `GET /connection-options`、`GET/POST /connections`、`POST /connections/{id}/probe`、`POST /connections/{id}/oauth/start`、`GET /mcp/oauth/callback`、`DELETE /connections/{id}`、`GET /connections/{id}/grants`、`DELETE /connection-grants/{id}` | 远程 MCP 目录、连通探测、OAuth 授权与资源授权撤销 |
| 模型、服务与额度 | `GET/POST /model-providers`、`PUT /model-providers/{providerId}`、`POST /model-providers/{providerId}/archive`、`GET/POST /model-profiles`、`PUT /model-profiles/{profileId}`、`PUT /model-profiles/default`、`POST /model-profiles/{profileId}/archive`、`GET/PUT /conversations/{conversation}/model`、`PUT /conversations/{id}/reasoning-effort`、`GET/PUT /service-settings/{provider}`、`GET/PUT /execution-settings`、`GET /sandbox/capabilities` | 服务商与模型档案、会话模型与思考强度覆盖、Tavily/E2B/出站代理设置、执行额度与沙箱就绪状态 |
| 事件流 | `GET /conversations/{id}/events?after=…` | authenticated fetch SSE 增量订阅 |

### SSE 增量协议（`schemaVersion: 2`）

客户端先调用 `GET /conversations/{id}/snapshot` 拿到一致快照和基准 `sequence`，再通过 authenticated fetch 订阅 `GET /conversations/{id}/events?after=<sequence>`。鉴权凭据只放在请求头，不放进 URL。

| 关注对象 | `kind` |
| --- | --- |
| 消息与流式增量 | `message`、`message_delta`、`thinking_delta`、`message_closed` |
| 任务、提案与交付 | `task`、`activity`、`approval`、`delivery`、`result`、`error` |
| 会话设置与记忆 | `title_changed`、`approval_mode_changed`、`reasoning_effort_changed`、`memory_updated`、`schedule_changed` |
| 沙箱与产物 | `sandbox_state`、`workspace_checkpointed`、`workspace_output`、`sandbox_command` |

- **序列与重同步**：同一会话的所有事件共享单调递增 `sequence`。客户端按 `sequence` 去重；如果出现序列缺口、协议版本不是 `2`，或收到 `409`（游标超出 7 天增量保留窗口或指向未来序列），客户端会重新拉取完整快照再续连。Web 与 Flutter 收到未知 `kind` 时也会恢复快照，只有传输心跳可直接忽略。
- **审批与完成**　收到 `approval` 时按随附的任务和提案更新界面。文章已经保存，任务仍可能处于 `queued`，模型还要继续回答。成功结束对应 `result` 和 `completed`。回放旧事件时以任务的 `status` 为准，见[改稿样例](examples/agent-edit.json)。
- **心跳与连接护栏**：服务端响应显式关闭代理缓冲（`Cache-Control: no-cache, no-transform`、`X-Accel-Buffering: no`），空闲建连时立即发出一帧心跳避免经过代理时首包卡住；随后每 15 秒发送保活并在 24 秒主动轮换连接。客户端配有 30 秒无数据看门狗和指数退避重连，遇到 `401/403/404` 立即停连。

## 前端接入与验证入口

- **前端交互与代码结构**：Web 与 Flutter 的页面布局、Cuelark 组件、上下文表盘、草稿持久化与超时护栏见[Agent 工作区](agent-frontend.md)。
- **后端集成与场景验收**：在仓库根目录运行 `corepack pnpm test:agent`。单独检查会话的流式进度、停止与恢复可运行 `python3 backend/scripts/test_agent.py --scenario conversation`。详见[后端测试说明](../backend/docs/testing.md)。
- **Web 前端 E2E 回归**：`apps/web/tests/e2e/redesign/` 包含 `agent.spec.ts`、`agent-workspace.spec.ts` 和 `agent-bypass.spec.ts` 等 Playwright 隔离用例（全 Mock `/api/**`，无需真实模型或账号），按常规本地开发流（默认 `http://localhost:5173`）运行，详见[测试与环境说明](testing-and-environments.md)。
- **跨端验收与真机边界**：Web/Flutter 联调验收脚本见[Agent 工作区](agent-frontend.md#复现跨端验收)。浏览器窄屏模拟和合成模型不能替代真机物理输入法、移动端软键盘或真实外部服务连通性验收。
