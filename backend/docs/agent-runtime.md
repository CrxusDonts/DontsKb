# 通用个人 Agent：任务、业务审批与个人设置

数据库编号说明：本文旧 Vxx 是历史切片编号，现已并入 [V1 初始 schema](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。当前 V1 只用于全新空库，后续从 V2 起增量追加；历史编号和验收引用不表示当前基线已重跑。

[文档导航](README.md)

设计依据为产品根文档中已确认的2026-11-07方案A。

当前实现位于 `agent`，采用 AgentScope Java **2.0.5**、Java 25、Spring MVC，模型接入无状态 Responses 和原生 Gemini。2026-11-15经用户明确授权从2.0.4升级；下文注明2.0.4的接入记录保留当时API边界，当前正式包和跨版本恢复另行验收。
已有问答、知识研究、文章/收集审批、受控 MCP、个人记忆和按需 E2B 工具链路；历史 Chat 实测记录不表示当前仍保留该协议。
旧 Nest/Pi 请求链路已退役，不双写、不自动回退。用户已要求仅保留当前逻辑，旧工具协议、旧轮次回退、单模型设置 API 和阶段门禁已退役；真实模型、外部服务与原生设备的验收范围按对应报告区分。

## 代码组织与责任归属

模块内保留应用、领域、基础设施与 HTTP 分层，层内按 task、conversation、material、approval、capture、mcp、memory、model
的实际职责分包。业务专属 DTO 与端口随功能组织；领域纯模型与策略放 model/service，不把框架 Harness 塑造成领域聚合。

`AgentService` 连续表达身份捕获、完整输入规范化、幂等回放、模型检查、材料冻结和原子受理。`TaskSubmission` 仅经校验工厂创建，
`TaskKind` 使用稳定 code/desc，公开 JSON 与存储仍使用既有 code。`MaterialContentReader` 负责正文加载、字节/hash 校验和
UTF-16 安全分页；稳定材料 ID、上传及实际阅读记录仍由材料用例协调。

`AgentScopeEngine` 通过纯构造注入装配模型与能力端口（无 `@Autowired` setter），统一使用 `TaskKind.AGENT` 单轨运行与断点/审批恢复。`SelectedTaskModel` 经 `SessionModelAdmission` 端口在每次模型请求前核对当前会话选择、绑定不可变模型版本并预留预算；`TaskExecutionMiddleware` 仍承担活动检查和临时记忆装配，准入事务中的能力由 `application.capability.CapabilityAdmission` 与 `TaskCapabilityAdmission` 端口冻结。`PersonalMemoryContext` 只生成请求上下文，不写框架历史；`CompletionReviewer`、`RubricCheck`、`EditTools`、`ResearchPlanMode`、`PlanFilesystem`、`TrustedSkills` 与旧阶段 prompt 均已删除，不再执行独立复核模型调用。

新任务准入把 `memory_save`、`memory_correct`、`memory_forget` 与 `recall_episodes` 成组冻结，统一由 `ToolDispatcher` 检查设备会话、任务权限并预留工具预算。偏好读取使用 AgentScope 2.0.5 的 `MemoryGetTool` 读取受租约约束的有界投影，每次模型调用重新读取。带范围的偏好优先匹配当前用户原话，明示承接任务时也检查冻结的上轮目标。这项匹配仅用于读取。个人记忆首次使用默认开启。保存时将 `MemorySaveTool` 的主文件追加映射为 PostgreSQL 偏好观察；偏好服务校验当前用户消息、记忆开关与写入条件并返回回执。AgentScope 的每日写入副本由虚拟工作区消化，权威证据保留在数据库。同会话工作集和已冻结技能继续使用原有入口，其他会话的历史按本人授权范围定向检索。

领取任务时冻结同一会话的工作记忆。若会话存在手动压缩锚点（V29 `agent_conversation_compactions`），`ConversationHistory.freeze` 将锚点及之前历史收敛为最新交接摘要（`HistoryWindow.compactionSummary`），仅追加锚点之后的完整轮次；否则最近至多 12 轮、合计 24,000 字符的问答保留连续原文，再往前最多保留 10 个已结束任务的目标摘录、状态、受阻原因及至多三个已核验交付名称。每项携带任务 ID 和目标版本，原始问答可按工作集句柄打开，或先用 `search_references` 找到句柄。等待审批和恢复执行沿用活动 AgentScope 检查点。因 AgentScope 2.0.5 内置 `CompactionMiddleware` 会写入宿主工作区、吞没租约/预算异常且遗漏 OpenAI 413 / Gemini 超窗错误，正式任务保持框架内置压缩与内置溢出恢复关闭，改由自有 **L1 `ToolResultProjection`**（父任务 17 个只读/可恢复工具结果按 `96 KiB` 软上限折叠为带 `resultRef` 与 160 字符 `preview` 的存根，永不折叠最近 4 次、错误、图片及编辑基准/提案/审批/回执）与 **L2 `ContextCompactionMiddleware`**（按可配 `contextWindowTokens` 或 `ModelContextWindows` 族推断阈值主动摘要并原地写回 `contextMutable()`，覆盖 OpenAI/Gemini 单次应急超窗重试，记录 `ExecutionItemKind.COMPACTION` 时间线项）及手动接口 `POST /api/v1/agent/conversations/{id}/compactions` 统一治理。详见[上下文压缩设计](../../docs/designs/agent-context-compaction.md)。

`ConversationEvents` 统一事件序号与载荷追加，强制加入原业务事务；`AgentEventsController` 通过 `ConversationEventObserver` 应用端口订阅唤醒通知，不再直接依赖 `EventSignal` 基础设施实现。

存储实现以 `Mybatis<Store端口名>` 命名。`MybatisPersonalMemoryStore`（`"agent.memory"`）与 `MybatisMcpConnectionStore`（`"agent.mcp"`）均委托 `OwnerLockApi` 获取账号咨询锁，删除 `identity_accounts` 跨模块 SQL；`MybatisTaskStore` 保留事务与围栏边界，配合 `AgentMapper.TASK` 从 `agent_workspace_checkpoints` 读取最新有效检查点的 `temporary_object_id`（已移除 `asset_ephemeral_objects` 跨模块 `JOIN`），并通过可选注入的 `ObjectProvider<AssetMaintenanceApi>` 批量调用 `filterStoredTemporaryIds` 精确判定 `sandbox.resumable`（缺省 Bean 时返回 `false`）。`TaskLifecycle` 接收状态、完成判定与 fencing 职责，`BudgetReservations` 接收模型/工具预留；SQL、锁顺序和事件共同提交保持。

McpGateway保留原公开签名，目录和部署契约由CatalogProbes处理，执行与查询由ActionExecutor处理，CredentialCodec在构建传输时解密并装配请求头，实际每次派发前仍重新授权。三个网络实现类已在infrastructure/mcp/transport，不属于应用端口。审批、外部操作、收集授权和记忆决策尚未上移，后置逐切片演进。

## 统一任务入口

任务模型统一使用 `TaskKind.AGENT`（`kind = "agent"`）；历史停用的 `agent_completion_checks_history` 表、旧 `requested_kind` / `rubric` 列以及创建任务请求里的 `kind` 字段已随 2026-11-22 V1 基线归并与 OpenAPI 清理一并移除。创建任务接口不再接受 `kind`（显式传入未知字段由 Jackson 严格校验返回 400）。
`POST /api/v1/agent/conversations/{id}/messages` 为唯一对话与任务受理入口：常规 `auto` 与 `new_task` 消息直接经 `ConversationMessageRouter`、`ConversationMessageService` 在同一数据库事务内写入用户消息并调用 `TaskStore.enqueue` 原子入队（返回 HTTP 200、`resolution = task_created`），同时唤醒 `AgentWorker` 交由 `AgentScopeEngine` 直接执行与增量流式推送（`message_delta` / `thinking_delta`），不再经过阻断式首轮模型路由或 `agent_conversation_turn_queue`；显式 `status_query` 零副作用返回 `status_reply`；显式 `steer` 与 `resume` 在核验目标任务与修订后原子提交。重复操作的请求指纹不一致返回 `operation_conflict`。SSE 端点 `/api/v1/agent/conversations/{id}/events` 显式输出 `Cache-Control: no-cache, no-transform` 与 `X-Accel-Buffering: no`，并在无积压事件时立即写入初始 `heartbeat` 帧，避免经过网关或缓冲层时首包卡顿。

显式 `contextRefs` 中的产物引用在受理时核对账号、会话与精确版本，并随任务冻结。模型请求附上受支持的图片或有界文本摘录。HTML 摘录包含可读正文。读取历史图片与沙箱截图时，Gemini 适配层保留工具回执顺序，并用原生图片字段提交图像。任务按需启动沙箱时，复用输入附件投影把对应原文件放入 `inputs/files/`，路径在 `inputs/manifest.json` 中登记。工作台显示每份文件的当前版本，更新内容会追加可回读的版本记录。V9 从现存元数据登记迁移时仍可定位的文件版本。

客户端提交 `documentDraft` 可请求新建文章草稿，或为所选文章及修订准备插入草稿。服务端在入队时登记对应交付项；插入任务的文档候选只适用于该文章和修订，并保留原文与标题。生成的候选仍通过文章审批确认。目标文章在发送前已变化时返回 `document_revision_conflict`。

权威工具目录包括 `DocumentReadTools` 提供的 `get_document_capabilities` 和 `read_document_blocks`、独立的块源码与作品工具、由 `ToolDispatcher` 注册的六个文档候选工具，以及固定的知识搜索、收集、服务连接、沙箱和联网工具。
`search_knowledge`、`read_document`、`read_document_blocks`、`read_block_source`、
`prepare_document_artifact`、`inspect_document_artifact`、`get_document_capabilities`、`prepare_document_create`、
`prepare_document_edit`、`inspect_document_candidate`、`apply_document_candidate`、`read_capture`、`create_capture_note`、
`list_connection_tools`、`query_connection`、`list_connection_actions`、`prepare_connection_action`。
候选准备/检查可以执行，但不产生正式文章写入；`apply_document_candidate`、`create_capture_note`、`prepare_connection_action`
进入显式 ASK，已有收集授权的低风险自动生效边界保持不变。MCP 调用仍核对冻结授权、部署 ACL 与当前连接状态，远端 readOnlyHint 不授予权限。
新任务受理时冻结工具名、审批角色、作品类型、MCP 范围和个人技能版本；恢复与目标修订沿用同一任务快照，不继承之后新增的配置或授权。Tavily 配置就绪时加入对应联网工具；远端执行配置就绪时加入按需沙箱，仅有已冻结个人技能时加入技能加载工具。没有沙箱能力时不装配沙箱工具或附加沙箱提示词。作品准备需私有附件上传能力，图形渲染另需可用的渲染环境。执行时仍复核撤销和权限；受理后依赖不可用时不会扩权或静默替换。
统一任务不强制研究计划，不开放宿主文件、宿主代码执行或未经目录装配的能力。

`agent` 正常输出回答即可通过通用完成条件（`answer_presence_v1`），不调用 `CompletionReviewer`，不要求研究计划、rubric 自检或业务回执；
回答本身不代表正式写入。取消、无回答、目标修订变化、阻塞、等待确认和失租仍按原有规则处理。
写入断点沿用产品审批恢复，目标修订变化时使用独立检查点，旧审批不会在新目标中复活。

`kind_resolved` 已退役；当前事件只接受正式消息 ID 与 sequence 协议。

## 从消息另开对话

`POST /api/v1/agent/conversations/{id}/forks` 接受一次操作的 `operationId` 和包含 `kind`、`id` 的消息锚点。普通会话消息和已闭合的流消息使用消息 ID，任务目标与最终回答使用任务 ID 和显示时的 `goalRevision`。创建时冻结截止位置的可见对话文字，生成属于新会话的 `fork_history` 消息。重试同一操作返回原结果。分支首次领取任务时把这些文字按原角色放入历史窗口，和分支以后的任务共用既有轮次与字符预算。源会话的任务引用、提案、附件权限与执行回执只留在源会话。

## 原会话定时执行

主 Agent 使用 `manage_schedule` 创建、列出和变更计划。每项计划保存原会话、创建任务、执行指令、IANA 时区、单次时刻或五段 cron。用户请求中的设备时区随提交冻结，指定时区优先。客户端在原会话读取 `GET /api/v1/agent/conversations/{id}/schedules`，通过 `POST /api/v1/agent/conversations/{id}/schedules/{scheduleId}/changes` 携带读取到的版本提交变更。服务端同事务追加 `schedule_changed` 会话事件，在线客户端收到后重新读取计划。

账号级入口 `GET /api/v1/agent/schedules` 汇总各会话的计划，`GET /api/v1/agent/schedules/runs` 返回实际投递的运行，可用 `scheduleId` 筛选。两者使用 `page`、`pageSize` 分页，默认每页 20，最多 100。计划返回创建任务与会话，运行使用发生记录上的 `scheduledFor`、触发任务的原始指令、当前状态和最多 300 字符的回答或阻塞摘要。投递成功与任务执行完成可以发生在不同时刻。

开启 Agent worker 的服务实例通过 PostgreSQL 锁领取到期计划，在同一事务内写入触发消息、普通任务、唯一发生记录和计划的下一状态。某期投递成功后，即使实例重启也只形成一项任务。计划与创建时的设备登录绑定，显式恢复时绑定到当前有效登录。到期任务按当时的消息队列、模型、预算及审批规则执行，临时收集授权与 MCP 快照不会从创建任务带入，自动任务也不能再创建计划。具体停机补投、暂停和会话容量行为见[用户运行说明](../../docs/agent-runtime.md#会话定时任务)。

## 派生子 Agent

主任务通过 `delegate_tasks` 传入有序的 `assignments`，每项包含 `goal`、可选 `role` 与可选 `context`。`DelegateTasksTool` 直接通过 AgentScope 2.0.5 的 `ReActAgent.streamEvents(...)` 驱动独立的内存态子 Agent（不再经黑盒 `SubAgentTool` 包装），实时记录思考摘要、工具调用步、耗时与分类错误，父 Agent 按输入顺序收到每项结果与引用后再合并答复。兄弟任务互不共享消息历史；单子任务最多迭代 12 轮，超时动态取 `min(父任务剩余时间, max(300s, 模型单次请求超时 × 2))` 并封顶 600 秒，同时显式透传 `modelExecutionConfig`。

子工具目录取父任务冻结权限与只读集合（`search_knowledge`、`read_document`、`read_capture`、`search_references`、`open_reference`、`read_execution_result`）的交集；子模型复用父会话模型、并发闸门与预算，并开启 `ToolResultProjection` 折叠旧的只读工具结果。单次产出超过 4,000 字时写入 `ExecutionResults` 得 `fullResultRef`，回传父 Agent 显式标记 `truncated` 与引用 ID，绝不静默丢字。写入、外网、外部连接、审批与长期记忆仍由主任务处理。

V15 与 V28 共同持久化子任务元数据与步骤轨迹表 `agent_delegated_task_steps`：单次分派最多 3 项，单 `goalRevision` 累计最多 9 项，唯一指纹仅约束 `running`/`succeeded` 状态以允许失败或取消后重派。主会话快照与 SSE 的 `delegatedTasks` 仅推极轻量摘要与单调 `traceVersion`（不推子任务 token 流或正文）；前端打开侧栏详情时才调用 `GET /api/v1/agent/tasks/{id}/delegated/{childId}?afterStep=` 按需拉取背景、增量步骤、关联冻结材料与完整正文。`POST /api/v1/agent/tasks/{id}/delegated/{childId}/cancel` 经归属校验并借助进程内 `ActiveDelegatedRunRegistry` 精准停止指定子任务；父任务取消或租约失效时，已完成子项保留，运行中子项转为 `parent_cancelled`。详见[派生子 Agent 设计](../../docs/designs/agent-subagents.md)。

## 历史简单问答与知识研究

历史普通问答不强制计划或额外自检请求，工具目录为空。历史知识研究装载原生 Plan Mode、可信 Skills 和知识只读工具。
`plan_enter` / `plan_write` 的工作区适配器只接受当前执行的 `plans/PLAN.md`，计划进入
PostgreSQL，不开放宿主文件。研究始终只读，移除将计划转换为代码执行授权的 `plan_exit`。可信技能使用框架
`HarnessSkillMiddleware` 与固定打包的研究方法；禁用本地技能扫描、动态技能、自学习、shell、任意文件、任意 URL 访问和子
Agent；研究可使用后文显式授权的只读 MCP。

`search_knowledge` 调用知识模块公开搜索 API，owner 由服务端执行上下文提供。`read_document` 首次读取时调用公开一致快照及
Markdown 投影，将文章标题、revision、SHA256
和不可变正文保存为任务材料；后续读取固定到同一版本。用户可选择最多5篇显式上下文，在受理时冻结；单任务最多20份材料。网页或文章正文都是不可信数据，不能扩大权限。

普通知识/连接材料每条最多64KiB；Tavily完整网页提取材料每条最多1MiB，每任务累计仍为1MiB、最多20份；超过16KiB的材料在任务关联落库后经公开AssetUploadApi进入私有S3。工具按12,000
UTF-16字符分页，避开代理对；读取位置持久化为连续前缀，不能跳过未读页后冒充完整阅读。快照区分冻结字符数和实际读取字符数。材料查看接口不改变模型阅读记录。先完成全部显式材料的归属和大小检查，再受理任务；此时没有S3副作用。后台按持久材料ID准备稳定对象键，未知上传与元数据确认按原操作核实，失去租约也不改用新键创建副本。当前回答仍限64KiB，超限受阻，不静默截断。

## 完成检查

框架 `AgentResultEvent` 只是候选回答。provider 的 `stop` 表示正常文字结束；`tool_calls`
还必须出现实际工具调用块并进入允许目录；截断、过滤和缺失结束不能完成。

简单问答使用 `answer_presence_v1`。当前 Agent 回答中的 Markdown 材料链接必须指向本任务实际读过的材料；普通无引用回答不增加阅读要求，代码示例中的协议文本不计作引用。知识研究还要求当前目标revision、计划、实际读过的来源引用和成功的 `research_rubric_v1`
：模型检查目标覆盖、材料依据、限制说明及未完成项。自检接收实际读取的材料正文，不只检查元数据；证据超过48,000字符时受阻，需缩小任务。此为模型自检，不能证明语义正确。

发现缺口后允许一次框架反馈补齐，所有额外模型请求仍预留同一预算；补齐前的草稿和检查追加到 `agent_completion_checks`
。缺口仍在、预算不足或存储失败都不能完成。最终结果、完成检查、任务状态和事件同事务保存。

## 文章修改切片

历史文章修改开放 `read_document_structure` 与 `prepare_document_edit`。工具描述显式提供以`type`为判别字段的语义操作JSON示例，模型准备不可变候选，不能调用正式确认入口。原生
Permission/HITL 把提案工具暂停到 ASK；提案保存来源完整原生正文、候选、语义计划、基准修订、目标 revision、digest
和30分钟有效期。超过16KiB的提案经稳定操作键进入私有S3；不把完整正文塞入SSE。

用户可检查修改前后全文、格式/属性和转换告警。确认只传提案ID、digest、客户端操作UUID；服务端再次检查当前与发起设备会话、owner、有效期、目标revision、资源归属和baseRevision。正式保存复用
`knowledge.api.KnowledgeEditApi`
的语义编译/CAS/历史/投影与不可变操作回执，和产品提案状态/操作记录同事务提交。文章版本变化会保留原提案并标记冲突，不修改原baseRevision，也不自动合并。拒绝、停止与过期只撤销尚未执行的提案；既成回执不会变成“未执行”。

确认一个提案只代表该次业务写入。没有其他待确认提案时，同一任务按原预算重新排队；Harness 通过2.0.4正式 `ConfirmResult`
和外部工具结果入口消费权威回执，继续剩余目标。最终还需回执存在、当前目标和 `business_receipt_rubric_v1`
检查通过，才完成任务。模型结束或首篇保存均不能代替全目标完成。业务完成自检按文章、收集或服务操作区分任务语义，以已批准变更与正式回执为依据；不要求纯收集附加文章审阅或研究引用，也不要求逐字复述limitations元数据，但禁止超出摘要证据声称全文或外部事实已核验。用户实际要求这些核验时，仍需相应证据。业务完成自检同时从当前fenced Harness的官方AgentState读取真实成功的read_document_structure结果（包括审批恢复前已持久化的结果），按文章/修订取最近10份、有界JSON摘录并保留截断标记；用户或模型自报的读取声明、失败工具结果不算读取证据。读取摘录与已批准摘要共用48,000字符余量，且不把读取升级为全文语义或外部事实核验。业务完成自检使用当前目标下已批准变更计划的有界摘要、变化块身份及独立权威回执，不再重复携带修改前后全文或因其超过48,000字符硬阻塞。每项证据限制4,000个JSON字符，变更摘录最多1,000个UTF-16字符且避开代理对边界，变化块身份保留完整ID的有界前缀；截断及未复核整篇正文均带显式limitations。完整批准候选与回执仍原样持久化并可查；摘要自检不能证明全文语义正确。保留一次缺口反馈，研究证据的原边界不变。

未知确认结果先按原操作或提案查询；仍无法确定时使用原ID/digest重试，不重建写入命令。浏览器按origin/owner/文章/提案分别持久化未结操作；任何pending优先保护编辑会话，旧响应不能覆盖另一提案的pending。收到成功回执后重新读取最新文章，再由现有修订/草稿保护流程接收；不会拿旧回执中的候选直接替换当前正文。文章情境侧栏与Agent中心使用同一会话/任务快照；附加上下文需要显式操作，只传已保存文章身份，不把本地未提交编辑当成服务器正文。确认前检查本机草稿，当前编辑器入口还会先协调保存。

本切片读取文章原生结构限64KiB，完整提案封套限4MiB；超限明确受阻，不截断。收集箱、连接、受控远程写入与记忆现状见后续章节；未配置部署契约的写入工具禁止启用。

## 新建页面提案

通用 `agent` 提供 `prepare_document_create(title, markdown)`，历史编辑任务工具集不增加该工具。
标题为1到200个 Unicode 码点，首尾空白归一化，控制字符与无效 Unicode 拒绝；纯文本正文为1到20000个码点。
正文按空行拆成原生 `paragraph`，段内换行、缩进和 Markdown 符号保留，不执行 Markdown 格式解析。
操作 UUID 由任务、目标修订及工具调用 ID 在服务端稳定生成，段落 ID 随该操作固定；模型不能指定操作 ID、父级或位置。

`document_create` 冻结标题及正文，复用摘要、16KiB超限转存与确认/拒绝机制，准备阶段不调用编辑预览，也不创建知识页面。
提案 `targetId` 为创建操作 UUID、`baseRevision=0`；确认回执的 `targetId` 才是实际文档 ID。
确认使用可信账号调用公开创建入口，父级和位置均为 null，按默认根位置追加；页面、导航、初始历史、创建幂等记录与提案回执同事务提交。
重复确认返回原回执，相同创建操作不生成第二篇。拒绝或摘要不匹配不创建页面；恢复只注入正式回执。真实模型与前端适配需另行验收。

## 收集箱与提案调整

收集整理任务只能读取本人已保存卡片并新建未发布纯文字条目，不覆盖或归档已有卡片，不添加附件或纯URL。
`capture.api.CaptureAgentApi`复用收集模块的幂等创建、归属检查和不可变创建回执；Agent不能访问收集模块内部仓储。普通收集创建接口不能自报
`source=agent`，此来源仅由上述正式业务API生成。材料以独立`captureId`冻结revision、原文/备注与SHA，不能冒充文章材料。

没有授权时，原生ASK暂停为不可变`capture_note`
提案，展示全部文字，确认与卡片/回执在同一业务事务提交。有授权时，同一原生调用仍经过服务端授权检查与事务回执；工具执行不直接完成用户目标。授权绑定owner、会话、发起设备会话、
`create_capture_note/new-inbox-text`范围，最长一小时，可撤销；只用于授权之后受理的任务。其他登录会话不会继承，文章修改不能借用此授权。

文章和收集卡片均可打开共享情境侧栏。附加当前内容需要显式操作，使用已保存身份；创建/修改回执后重新查询业务数据。待确认提案可「调整要求」：推进目标revision、撤销尚未应用的旧提案并保留审计、用量和已提交结果；新的候选重新确认，不能改写旧提案或自动套用新baseRevision。

## 服务连接与个人记忆

聊天中的 `mcp_access` 提案写明服务、理由和资源。用户可选已有连接或就地添加 GitHub / 自定义 HTTPS 服务。已批准的范围绑定账号，原任务按任务 ID 与目标修订恢复。GitHub 查询和写入都按实际参数检查批准的仓库，自定义服务器授权整个连接。查询证据落库前再次核验连接和权限。

AgentScope Java 的 MCP 客户端通过有界传输访问服务器，解析地址后为实际连接固定公开 IP，并验证原域名证书。目录支持分页，检索一次最多给模型五个匹配工具的真实定义。服务端识别的 GitHub 仓库只读能力及部署声明的只读工具可直接执行，未知工具逐次提案。详见[连接与授权设计](../../docs/designs/agent-mcp-connections.md)。

个人偏好由用户任务原话和 AgentScope 工具回执写入，默认开启。程序在每次模型调用前按可信账号和目标范围临时装入有限的偏好条目。情景检索从 PostgreSQL 的会话、终态任务与交付构造结果。设置关闭后禁止模型写入、召回与情景检索。权限、来源、修订与事务围栏以服务端为准。详见[分层记忆设计](../../docs/designs/agent-layered-memory.md)。

共享Web客户端提供桌面及移动视口的发送、排队、引导、停止、材料、审批及设置。原生桥复用同一认证fetch、流式Response和AbortSignal，生产开关仍关闭；本地Vite可用
当前一级入口验证。Android debug构建与不同浏览器登录会话的共享快照不等于真机、物理输入法、原生软键盘或屏幕阅读器验收。

## 经审批的外部服务操作

任务按意图调用 `list_connection_tools` 或 `list_connection_actions`，从当前已授权的范围中获取至多五个原生 MCP 工具定义。缺少范围时，`request_mcp_access` 暂停原任务，由用户选择连接与业务范围。查询与写提案均按服务器公布的 schema 提交原生参数；标准 GitHub 只读名单和部署配置可信只读工具可以查询，通用连接的未知工具按写入处理，远端注解只提供提示。

每次写入都单独向用户展示连接、工具名称和完整参数。提案本地冻结端点和工具契约及完整参数，哈希用来检测篡改；远端只收到获准的原生参数。写入前至少在确认、后台领取及实际 HTTP 派发边界重新核对权限、连接、目标与租约。一次后台派发从原任务预留一项工具调用及最多 60 秒，明确未派发才释放对应的时间预留。

应用用官方 SDK 接收标准 MCP 返回，将文本、结构化数据和资源链接记录在回执，并绑定到原提案和已批准参数。GitHub 官方连接的 `issue_write` 未提供标准资源链接时，只能把实际返回且与批准仓库及目标匹配的 Issue URL 映射为可打开链接。查询结果写入材料与会话事件前在一个事务内复核连接和业务范围。已发请求若丢失响应、返回工具错误或执行中断，则保留未知状态。MCP 通用协议没有操作状态查询；应在外部服务人工核实，原提案不会重新派发。停止任务前已经提交的有效回执仍可保存，任务不会因此重新排队。

## 排队、引导、停止与恢复

新任务的 v2 工具目录按已授权能力包含候选或作品的显式放弃能力；历史任务继续使用原来冻结的目录。放弃保留原因和审计，不允许放弃待确认提案、执行中或结果未知的写入，也不能放弃状态未确定的上传。候选已停止或放弃时，任务保留未完成解释；就绪候选尚未请求确认时，执行器最多补一次反馈。任务快照的 `outcome` 单独保存目标达成标志和解释，未达成的解释不会作为成功 `answer` 或正式结果。

队列按会话内创建时间、任务 ID 决定执行顺序。`running`、`stopping`、`waiting_confirmation` 阻止同会话领取下一项。快照的 `canManageQueuedTask` 标记首次执行前可以管理的普通任务，`canApplyQueuedText` 标记其中可作为纯文字补充的任务。

`POST /tasks/{id}/queue-action` 使用源任务的 `goalRevision` 与幂等键 `operationId`。`withdraw` 仅移除仍在排队的源任务。`apply` 还核验同会话目标任务的 ID、修订及运行状态，在一个事务内消费等待项并将其最新正文追加到目标。来源已执行、版本变化或目标已结束都会拒绝操作。来源任务用 `queueDisposition` 记录 `removed` 或 `applied`，让快照、事件和重新进入会话后的展示一致。原任务继续使用原有 steer 流程更新目标修订，旧运行失去提交权限，既有预算和权限范围继续适用。

任务快照及携带任务的会话事件都提供 `canResume`。快照与写入命令共用任务领域的恢复规则，写入时在任务锁内再次检查。核验使用当前目标修订的交付结果和在途提案。草稿文件的交付原因使用 `output_unpublished`，缺文件使用 `output_missing`，两端据此显示本地化说明。

新任务及显式继续的新预算轮次默认最多128次模型派发、512次工具扣减、3600000毫秒主动时间和1048576输出token；原有轮次缺少策略快照时沿用旧额度。请求与工具在执行前持久预留；模型没有可信usage时输出预留保留，可信usage按output结算，不额外叠加reasoning token。任务详情保留累计用量，并提供当前轮冻结策略、扣减、实际尝试与未知输出用量。停止先为
`stopping`，执行确认停止后 `cancelled`；断线或关闭页面只停止观察。

本人执行设置通过 `/api/v1/agent/execution-settings` 读取或以 operationId/baseRevision 幂等 CAS 保存，只影响新任务或显式继续的新轮次。部署可通过 `backend.agent.execution-bounds.active-millis`、`model-requests`、`tool-calls`、`output-tokens` 下调硬上限；原个人设置保留，响应中的 `limitedFields` 标明受限项。待确认阶段释放执行租约，不计入主动时间。

重启的过期执行进入 `blocked/execution_interrupted`
，保留材料、计划、片段和预留，不自动重发未知模型请求。用户显式「继续任务（新预算）」才创建新的预算轮次；操作UUID幂等，累计用量不清零。框架会话按task稳定存储，当前run调用通过fencing适配读取/更新同一JDBC断点，旧worker不能覆盖。同目标修订的编辑继续消费已确认回执，不重放正式业务写入；编辑目标被显式引导到新revision时，旧原生ASK断点只保留审计，新revision使用独立框架断点，产品材料、回执及累计预算保留。

## 数据、安全与协议

普通 Agent 任务对 Gemini 和 Responses 的结束原因分别处理。长度截断（`model_output_limit`）丢弃该响应的整批调用，包括 JSON 看似完整的前项。模型请求达到总期限或空闲期限、网络报告请求超时，或上游返回 HTTP 408、504、524 时，任务以 `model_request_timeout` 暂停，用户可以继续同一任务。流提前结束（`model_stream_interrupted`）保留已有进度。畸形函数调用沿用 `model_output_incomplete`。写入结果未知时先核对原操作，有待审批操作时先处理审批。

普通任务遇到长度截断，若框架检查点仍是当前首轮原问题，或包含本次运行的已完成工具回执，且无挂起调用、租约与预算允许，可在同一运行内恢复一次。纯推理、文字、工具参数都可能用尽额度。恢复沿用检查点中的结果；问答可压缩重答，创作取一个仍缺的单元保存，已有文件或作品继续局部修改。当截断的是 `write_file` 且已读回执与目标明确匹配时，恢复调用强制绑定同一文件或作品的局部编辑工具。目标有歧义时保留选择。恢复最多连续三批只读定位；写入只接受单个调用，并拦截已成功的相同操作和对已保存路径的整文件重写。完成这一步后恢复正常工具使用。再次截断、预算不足或缺少安全检查点时，等待用户选择继续或发起新问题。

V21保存会话、任务、执行、事件、结果和非秘密模型绑定；V22增量加入研究材料、目标操作、阅读位置、授权预算轮次与完成检查，V23新增附件幂等准备记录，V24加入不可变提案、确认操作日志和待确认状态，V25–V28增加收集授权、个人记忆、连接及
MCP 调用输入摘要。V29增加受控外部操作、提案状态和租约，V30增加独立核实预算及累计用量，V32增加原始提交类型和自动判断事件，V33把自动任务接入统一类型并收紧新任务类型，V34增加新建页面提案类型。`JdbcAgentStateStore`
独立commit，不等于业务事务；关闭自动建表。Redis仍使用既有Redisson/Sa-Token，不保存权威任务。

后台最多2个任务、每会话1个活动任务。虚拟worker和专用有界Reactor
scheduler隔离JDBC，Servlet不等待模型循环。30秒租约/fencing保护所有提交。任务冻结owner与发起设备会话的不可逆引用，不保存Bearer；运行前、模型/工具边界及运行中检查会话撤销。Jackson2/3分别配置，不替换公共mapper。MCP连接保留独立网络策略；模型HTTP采用官方SDK行为。

公开API统一为 `/api/v1/agent`，JSON使用 `{code,desc,data}`；静态Java OpenAPI生成客户端：

| 接口                                              | 行为                                                                    |
|---------------------------------------------------|-------------------------------------------------------------------------|
| GET `/models`                                     | 非秘密绑定及配置可受理状态，不代表模型实测                              |
| GET/POST `/conversations`                         | 最近50个本人会话、幂等创建                                              |
| GET `/conversations/{id}/snapshot`                | 一致快照、任务、计划、材料元数据、结果和sequence                        |
| POST `/conversations/{id}/messages`               | 发送新任务、补充当前目标、查询状态或显式授权继续执行 |
| POST `/conversations/{id}/compactions`            | 幂等手动会话上下文压缩，写入 V29 锚点与可见 `compaction_summary` 分割消息 |
| PATCH `/tasks/{id}`                               | 编辑排队目标；operationId、baseRevision、instruction                    |
| POST `/tasks/{id}/queue-action`                   | 按源版本移除等待项，或将其文字补入指定版本的当前任务 |
| POST `/tasks/{id}/cancel`                         | 请求停止当前任务。移除普通等待项使用 queue-action |
| GET `/context-documents?q=…`                      | 本人活动文章候选                                                        |
| GET `/tasks/{id}/materials/{materialId}?offset=…` | 归属隔离的冻结材料分页                                                  |
| GET `/proposals/{id}`                             | 归属隔离的不可变完整候选与回执                                          |
| POST `/proposals/{id}/confirm`                    | digest与operationId确认；不接收客户端重构操作                           |
| POST `/proposals/{id}/authorize-mcp`               | digest、幂等操作 UUID、连接及业务范围，确认后恢复原任务                     |
| POST `/proposals/{id}/reject`                     | 拒绝不可变提案                                                          |
| GET `/operations/{operationId}`                   | 按原确认操作核实权威结果                                                |
| GET `/conversations/{id}/events?after=…`          | authenticated fetch SSE，凭据只在头部                                   |

SSE先读快照再按sequence续传；重复去重、缺口重同步。7天增量保留边界或未来游标返回409，最终结果不依赖增量。连接25秒且重新鉴权，最多64观察者。

Web `features/personal-agent`只消费Java生成协议，复用 `@dontskb/ui`
和真实tokens。草稿及未知受理操作按origin/owner/conversation隔离，先保存草稿，冻结研究选项及引导目标revision；未知结果重试沿用同一操作键，明确拒绝后可编辑。

## 配置

模型只使用「设置 → 模型服务」保存的个人配置；新会话默认也在页面选择。未配置时明确不可用，不读取环境模型或自动回退。会话下一次请求复验最新确认选择，在途请求保留不可变版本，详见[模型设置](features/model-settings.md)。

Tavily、E2B 在统一「设置 → 连接与授权」管理启用状态、API Key 与 E2B 模板。凭据按账号加密保存，新任务绑定当时的不可变版本；轮换不改变旧任务，停用阻止新调用，但仍允许清理旧实例。`available` 只表示本地配置完整且可解密，不代表供应商连通性，详见[服务设置](features/tool-service-settings.md)。

| 环境变量 | 当前含义 |
|---|---|
| `BACKEND_AGENT_ENABLED` | 服务端任务受理开关 |
| `BACKEND_AGENT_CREDENTIAL_MASTER_KEY` | Base64 32字节AES主密钥，保护页面保存的模型和工具Key；AAD命名空间分别隔离 |
| `BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY` | 独立32字节主密钥，保护沙箱执行状态；不得复用模型密钥 |
| `BACKEND_AGENT_ALLOW_LOOPBACK_HTTP` | 默认false；仅受控测试允许字面量回环HTTP模型地址 |

部署不再接收模型地址/名称/Key、Tavily Key、E2B Key/模板/启用变量；旧别名及模板文件也不作为业务配置。普通启动器剔除这些旧变量，不改写私有环境文件。没有主密钥不生成临时默认Key，普通知识库仍可使用。MCP连接继续关闭重定向；模型沿官方SDK传输默认值。禁用框架原始日志，应用只记录安全状态与异常类别。

公开 HTTP 见[静态 OpenAPI](../backend-app/src/main/resources/static/openapi.yaml)。SSE 为显式流式例外，以 authenticated
fetch 消费；快照和 sequence 恢复、重复事件去重、7天增量过期边界和未来游标强制重同步。单连接25秒，最多64观察者；最终任务/回答不依赖增量保留。

## 验证

```sh
./mvnw -pl agent -am test
python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb
```

脚本只自建并回收本次 PostgreSQL17.6/Redis7.4.2/S3、随机测试账号和进程，不读取`.env`。显式注入 `TEST_DATABASE_URL` 后使用
`agent-integration` profile 运行真实迁移、JDBC、事务、并发、fencing、预算、上下文、引导、显式恢复、取消与过期用例；缺少专用配置时测试必须失败。测试
provider 为明确合成 HTTP/SSE 服务，应用和框架真实运行；真实模型/MCP不能据此视为已验收。

随后运行真实 JAR HTTP/SSE、会话撤销、取消/排队、重启和当前Web的390/1440浅深色浏览器验证。证据保存在忽略的
`.local/agent-tests/<run-id>/`；不启用trace/HAR、不记录密码或令牌。物理输入法、手机键盘、原生壳和屏幕阅读器未由此证明。

## MCP部署配置与密钥

内置 GitHub 连接指向官方托管服务。自定义连接允许公开 HTTPS Streamable HTTP 端点。部署还可在 `backend.agent.mcp.profiles` 中固定服务并以 `read-tools` 明确可直接查询的工具名。未配置 OAuth 客户端时，GitHub 可用访问令牌接入。

`BACKEND_AGENT_MCP_MASTER_KEY_V1` 为 Base64 编码的 32 字节加密主密钥，默认沿用持久化的 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY`。轮换时保留现存密文引用的密钥版本。OAuth 按注册的发行方与资源绑定客户端，使用一次性 state、PKCE S256 与短时回调，支持供应商签发的 refresh token。GitHub OAuth App 默认申请 `public_repo`，私库访问由部署者显式配置 `BACKEND_AGENT_MCP_GITHUB_OAUTH_SCOPES`。公网回调和客户端注册方式见[连接部署说明](../../docs/designs/agent-mcp-connections.md)。

账号可通过 `GET /connection-options` 查看可用服务与认证方式，`POST /connections` 添加连接，`POST /connections/{id}/oauth/start` 发起浏览器授权，`POST /connections/{id}/probe` 探测目录。原任务在 `POST /proposals/{id}/authorize-mcp` 批准资源后恢复。资源授权可通过 `GET /connections/{id}/grants` 查看并由 `DELETE /connection-grants/{id}` 撤销。以上账号接口均位于 `/api/v1/agent`。V13 与 V14 负责连接认证状态、账号资源授权和任务范围快照。

## 会话目录事项投影

`AgentConversation` 通过 `attention` 返回具体任务和审批入口，不再公开聚合状态计数或赋予会话完成状态。owner 范围的权威表单查询投影 queued/running/stopping 任务，以及等待确认任务中当前目标修订下未过期的 pending 提案；executing/unknown 需要执行或核实，不属于待用户确认。无新增派生存储或迁移。返回仍为最近50个会话，客户端当前会话随实时快照更新，其他会话目录前台15秒刷新。

收集提案确认的expired/rejected/cancelled终态在等待状态校验前返回；operationId、动作及digest指纹仍先核对。首次过期确认记录的原操作可精确重放，不能因任务已受阻改报409；更改digest或将原标识用于不同请求仍拒绝。

## 模型协议与运行约束

可选联网能力见 [Tavily工具](features/tavily.md)：受控Search/Extract/Crawl和持久化异步Research，配置后才装配，沿用任务预算、材料与恢复边界。它们是应用函数工具，下文仍禁止模型供应商托管web_search。

账号按服务商配置模型端点、协议、密钥与 Gemini 代理选项。会话分流、任务执行及收集模型从绑定版本选择官方 Responses 或 Gemini 模型。Gemini 支持流式工具调用；相同模型版本可重放工具返回所需的签名。[模型服务设置](features/model-settings.md)
Responses采用流式输出和完整本地上下文。个人模型的推理强度在页面配置并随请求绑定冻结；单次默认最多16384输出token、总期限180秒。未来新模型绑定未配置推理强度时不发送该字段；缺少策略快照的旧轮次也保留原low。请求总期限取配置和剩余主动时间的较小值；不足30秒不再派发。模型事件空闲默认90秒且不超过总期限；这不是字节级socket空闲检测。官方客户端的部署上界为600秒，每次请求实际期限另行收紧。历史任务完成复核仍为8192；统一任务不额外复核。
每次请求可由任务、运行、模型请求 ID 关联到诊断日志，含协议、脱敏端点及模型标识、绑定上限及来源、可核实的序列化上限、结束原因和耗时。新模型配置不填写上限时沿用 16,384，旧绑定保留原值并标明来源未知。准入仍以整笔预留检查任务剩余额度。Gemini 在发送前以字节流核验可重放且不超过 2 MiB 的请求，并将同一份字节发给 SDK 端点。超出核验范围时日志中的序列化上限为空，仍使用绑定额度。

Gemini 使用官方格式器收到的原始结构检查终态用量。输入、缓存和输出口径一致时按请求幂等结算，输出包含候选输出和 thinking 各一次。缺少必要字段、未收到终态或计数矛盾时保留预留。Responses 的 SDK 归一化用量缺少原始字段存在性和整数范围，保留预留并标注来源。应用出站值、代理转发和供应商账单分别核实。

推理模型的 token 上限包含内部思考，不能只按最终JSON长度估算。此前分类探测的预算已随分类路径删除；旧的1024完成复核已实测在思考阶段以 `length` 截断，因此历史复核保持8192上限。每轮预算按受理时冻结的策略执行；单次输出额度不增加总额度，旧类型完成复核遇到超时或截断时受阻。`ThinkingBlock` 不拼入完成复核JSON。

历史任务的完成复核使用当前选择的个人模型推理参数，不另设部署覆盖项。
此前真实模型验收的 `/models` 元数据报告hy4默认high、支持high/low/none。独立high复核在8192下仍可耗尽token或90秒超时；low探测65秒完成但另次仍截断，故当时真实验收显式选择复核none，同一旧证据1.6秒返回含false的完整JSON。这些结果仅证明当时的历史类型切片；统一任务已经去除复核和rubric要求，仍沿用ASK与正式回执边界，真实模型需重新验收。输出预算计入推理token及强度控制见[OpenRouter官方说明](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens)。

直接使用官方2.0.5 Responses公开Builder，不注入客户端、不改写SSE。经用户允许升级后，由正式2.0.5原生处理缺失/null的可选用量细项；原usage兼容器与补丁模块均已删除，历史构建验收不代表当前链路已验证。任务展示区分请求/工具额度扣减、真实尝试及已知和未知输出；真实供应商兼容性需单独核验。

Responses 固定 `store=false`，不发送 `previous_response_id`，不依赖服务端保存历史。
统一入口提供固定目录的应用函数工具，历史任务仍按原类型装配；不启用 web_search、code_interpreter、image_generation、tool_search 等托管工具。
每次实际请求预留一次模型预算。工具派发记录实际尝试，原生 ASK 的确认恢复另外记录一次尝试，并沿用原调用已扣减的工具额度。模型生成工具参数时的展示进度不计费。

OpenRouter 等 Responses 兼容提供方在页面填写基础地址、模型名及 Key，按实际支持范围设置推理强度；保存不自动调用供应商。

默认只允许 HTTPS；测试才显式允许字面量 `127.0.0.1` / `[::1]` 的 HTTP。
地址禁止 userinfo、query、fragment；Responses 的连接、重定向、代理、日志及网络取消沿官方模型/SDK默认行为，应用不再维护共享HTTP或Call登记。框架单请求仍配置maxAttempts=1和180秒时限；停止沿框架订阅取消，不提供额外响应头前Call取消保证。
公开Builder替代同包桥接的决定见 [ADR 0014](decisions/0014-responses-controlled-client.md)。

合成协议验收支持 `python3 scripts/test_agent.py --client-root /absolute/path/to/client --api-style responses`；
缺省为responses且不再接受chat。合成通过不代表真实OpenRouter模型、外部MCP或原生设备已验收。

## 思考事件与实时观察

`AgentScopeEngine.consume` 将 AgentScope 2.0.4 的 `ThinkingBlockDeltaEvent` 写为 `thinking_delta`，
思考和回答增量共用 `EventPayload.text`。思考只存事件，独立的 `thinking_bytes` 预算跨执行恢复累计；
单任务最多记录 65536 个 UTF-8 字节，导致超限的整段及后续思考不再记录，任务继续，回答与完成判定不受影响。
V35 将历史 `kind_resolved` 转为 `activity`，保留原序号与载荷。

会话事件在业务事务提交后通过 `EventSignal` 通知本进程内的全部观察者；回滚不通知。
观察连接先注册再读取积压，以合并通知版本防止读取和等待之间丢失唤醒。
积压发完后最多等待 15 秒，超时发送心跳，等待同时受原有 24 秒连接窗口限制。
完成、超时、错误及观察循环退出都会注销等待；最后一位观察者注销时移除会话通道。
数据库与序号仍是续传依据，进程内通知不用于跨实例广播。

## 原生文章候选与模型纠错

文档候选工具集中在 `application.content.tool`。`CandidateToolHandlers` 注册工具，`CandidateToolProtocol` 定义参数和诊断，`CandidateContentSources` 读取正文与沙箱来源，`CandidateToolOperations` 处理候选的准备、修改和审批。

`ToolDispatcher` 调度 `prepare_document_create`、`prepare_document_edit`、`inspect_document_candidate`、`revise_document_candidate`、`discard_document_candidate` 和 `apply_document_candidate`。准备与修订执行真实 Markdown 或原生正文校验，返回候选引用、状态和可定位的诊断。`apply_document_candidate` 通过 AgentScope 原生 ASK 触发提案准备，首次发起时扣减一次工具额度。确认后的恢复记录同一调用的一次尝试，并按框架断点回注正式回执。

新建正文复用正式CommonMark解析器；native和结构化operations保留原生节点、marks、blockId及baseRevision。候选与调用结果通过V37保存，按owner/task/goalRevision隔离；同call精确重放，版本CAS、旧轮次初次加最多两次修正和目标累计六次修正跨恢复有效；新策略轮次由冻结额度决定单候选16次及目标累计64次修正。错误修正不创建正式审批；模型结束时仍有未提交/无效候选会阻塞。只读参数错误不消耗内容修复预算。

每个任务保留十个提案名额，有正式回执的分段文章编辑在保存后释放名额。待决分段和其他类型的提案仍计入限额，模型和工具调用继续使用任务执行预算。

request只冻结当前READY版本和digest；旧版本、错抄或不属于当前目标的候选返回不泄漏内容的系统拒绝，通过已持久的系统决议恢复为模型可读诊断。系统拒绝不是用户拒绝。实际确认仍走原审批、知识库事务与正式回执；新建与修改冻结真实原生正文，确认不重新解释候选。大提案S3上传在fenced数据库事务外执行。

目录/native读取有界；outline每页64块、游标绑定owner/文章/修订/子树；native超64KiB明确要求缩小子树，绝不截断JSON。候选inspect读取保存的真实内容或摘要。

原生语义处理器与`read_block_source`、`prepare_document_artifact`、`inspect_document_artifact`已接入通用任务。Mermaid/draw.io使用固定实际离线渲染器，HTML只结构校验；READY作品通过临时引用编译进原生候选，正式确认同事务绑定。draw.io只新建/整图替换。公开提案详情新增作品报告，Web可核对全部页与完整源码；配置、错误恢复、材料预算与实际边界见[原生语义与作品](features/agent-rich-content.md)。

隔离验收：`python3 scripts/test_rich_content.py`建立本次专用PG并显式传入TEST_DATABASE_URL；`python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario rich-content --skip-jdbc`使用已构建JAR，在本次PG/Redis/S3上运行真实HTTP/SSE和浏览器，模型传输为明确合成服务，不代表真实模型或外网渲染。

## E2B 代码任务与源码复用

通用Agent按需使用同模块的 DemandSandbox / SandboxExecution / E2bSessionBridge / WorkspaceOutputs / AgentSkills。首次实际执行工具才创建实例，普通回答零实例；任务只提交executionInputs材料，没有逐任务enabled授权开关。工作区产物与附件通过不可变私有资产归档，沙箱按原 ID 实际销毁；TaskView / SSE 返回产品回执而非框架内部状态。配置、目录、预算、撤销与恢复边界见[代码沙箱专题](features/agent-sandbox.md)。

用户要求下载文件时，任务在准入和目标修订时登记逐项交付要求。要求可约束相对路径、文件名、格式或文件数量。通用执行器收到这份清单，并通过 `publish_workspace_output` 发布文件。交付核验读取同一账号、任务及目标修订的工作区发布记录，每个文件只满足一个要求。仅自动归档的文件仍是草稿。必选文件缺失时，系统提示执行器补齐。最终仍有缺项时，任务保留已发布文件和缺项状态。

评审修复后的执行边界：致命工具故障在本次 Sandbox 中锁存，FencedAgentStateStore 提交与下一模型请求均重验；write/edit/load 成功后保存检查点，execute 前保存；已有检查点（含合法空目录）时不重装载 reuse。WorkspaceFiles 与模型初始输入只读取当前任务的有界材料元数据，任务投影通过一次 LATERAL 取得最新沙箱。个人代码技能的同名查询包含撤销修订，发布、冲突重载和未知精确重试见[沙箱专题](features/agent-sandbox.md)。

图表执行已收敛为通用沙箱预置程序：E2bArtifactRenderer只选择 SandboxExecutionTemplate 与核验结果，代码桥接与其复用 E2bRuntime / E2bExecutionSession / E2bFiles。控制面和创建策略唯一，部署只配置一份模板。产品权限、任务预算、批准、正式回执继续独立。


## 会话历史与事项定位

会话是可持续交流的容器，任务状态不提升为会话状态。`GET /api/v1/agent/conversations` 与快照内的会话对象以 `attention` 替换 `activeTasks` / `pendingApprovals` / `completedTasks`。每个入口包含 `kind`（`task` 或 `approval`）、`taskId`、`proposalId`（任务入口为 null）、`title`、`status`。服务端同一 owner 隔离查询投影排队/运行/停止任务，以及当前目标修订下未过期、仍待用户决定的 pending 提案；executing/unknown 不属于待用户确认事项。无新迁移。

Web 保留标题搜索、最近活动排序及今天/昨天/过去 7 天/更早分组。点击标题打开会话；点击单项提示直接定位，多项提示通过菜单选择具体任务或提案。`/agent?c=<conversationId>&task=<taskId>&proposal=<proposalId>` 保存定位，URL 不含凭据。客户端等待匹配的会话快照及侧栏/菜单关闭，再在对应任务内滚动并聚焦内容容器，不聚焦或自动触发写入按钮。重复点击可重新定位；流式更新不抢焦点或将目标拉到末尾。“回到最新”清除定位。失效目标提供返回会话的提示；已处理提案仍可定位原记录。

选中会话的提示来自当前任务快照，随认证 SSE 更新；其他会话沿用 15 秒列表刷新。提案确认/拒绝继续使用既有审批和回执流程；历史提示不增加授权，也不绕过 owner、设备会话、digest、过期或修订校验。


## 提示词资源

主助手由已准入工具贡献跨工具指引，参数随工具 schema 提供，复杂格式按需读取。固定角色、恢复反馈和上下文说明在 `agent/src/main/resources/agent-prompts/` 的 Markdown 中维护。`AgentPromptConfiguration` 在启动时校验并缓存完整类型化目录，缺失/空白/非法模板不回退。动态目标、材料、记忆和回执由 Java 按原权限边界组装，不进入共享文本缓存；修改资源后需要重新构建并重启，不热加载。路径、具名参数和验证命令见[提示词维护](features/agent-prompts.md)。

## 2.0.4 接入修复：流式、恢复与资源边界

原生 `reasoning_summary_text.delta` 与回答文本按增量持久化并经认证 SSE 推送；最终 raw reasoning 元数据不再转换成假增量。
个人模型设置可显式启用 `reasoningSummary`（默认关闭），通过原生
`reasoning.summary=auto` 请求摘要；不支持时失败，不自动降级重发。偏好随不可变模型版本冻结，见[模型设置](features/model-settings.md)。

模型工厂使用官方OpenAIResponsesChatModel公开Builder，流式协议与工具循环沿框架。旧StatelessResponsesModel、finishReason改写和旧受控客户端已删除。当前SelectedTaskModel承担逐请求模型/额度绑定；出站移除官方mapper无法重放的普通推理片段，保留原始框架状态、正文、工具call/result、图片和同源可重放的加密推理。用量解析使用官方发布依赖，不修改SDK、不补缺失字段；上游解析失败保持真实失败。任务完成判定读取最终消息的openai.response.status，明确非completed不作为产品任务完成。
固定2.0.4对带工具的非加密ThinkingBlock重放会报错；仅摘要输入与encrypted_content输入分别测试，不用夹具替换掩盖原生限制。
`ModelCallStart` 更新模型阶段；`ToolCallStart` 写入 `currentAction=preparing:工具名`，表示仍在生成调用参数。
前端显示准备进度，并不把它计入已执行尝试；真实 acting/审批仍复用现有预算与正式回执。Model 包装链保留能力与响应 metadata。

预算耗尽留下的全 PENDING 断点以空输入交给框架继续权限流程；ASK 与外部执行分别核对。
正式 2.0.4 的真实外部暂停为 ALLOWED 调用加 assistant 外部请求标记，必须匹配产品正式回执后续接；不能仅凭
SUBMITTED 枚举名判断。孤立 ALLOWED、矛盾混合阶段或未知结果拒绝自动重放。适用的个人偏好按模型请求预算读取，撤销在下次模型请求生效。

MCP 初始化只握手。显式目录发现最多20页（空页同样计数）、256工具、所有页累计1MiB，整体15秒，另保留单响应512KiB限制；
循环cursor、超量和超时失败。目录变更通知不触发 SDK 隐式目录预取，query/perform 不额外全量 listTools。

只读研究复用原生 PlanModeManager、PlanWriteTool 与状态断点，提示中不再要求不存在的 plan_exit。
沙箱命令前后均保存检查点；只有后快照持久成功后才发布成功命令结果。恢复核对全部命令与后快照，不只回放stdout；
未知命令或缺少对应后快照明确阻塞，不重派。

## 执行项与对话时间线

V50 增加产品侧 agent_execution_items 与当前模型响应起始位置。TaskExecutionMiddleware 使用2.0.4正式 onReasoning/onActing 观察模型说明和实际工具返回，保留框架工具循环。说明与工具项按时间排列，AgentTask.currentText 单独投影当前回复，不把早前说明拼进正文。执行项不是业务回执；正式审批/外部写继续使用原用例及回执判定。

GET /api/v1/agent/tasks/{id}/execution-items 提供每页20条 owner/task 隔离摘要，cursor为前页末项ID；/{itemId}按需读取有界脱敏详情。记录和 activity.payload.executionItem 摘要在会话锁、当前 goalRevision 与 lease fencing 下共同提交。相同id/revision不重复推进sequence，旧版本不能覆盖结束记录；原租约失效且没有结束事件的记录在读取时显示unknown。原会话SSE认证、序号续传和超期重同步不变。

工具输入最多4096 UTF-16单元，文本输出最多16384；脱敏覆盖敏感字段、Bearer、签名查询参数、常见Key与带userinfo的URL，截断明确标记。非文本SDK块不序列化到产品历史。仅相同框架callId再次派发关联retryOf，同名调用不推断为重试。旧activity没有的详情不回填或补造。公开契约见OpenAPI；客户端本轮说明见产品根 docs/superpowers/reports/2026-11-14-agent-conversation-interaction.md。

验证目录：.local/agent-tests/19a1b6dc10f0（真实JDBC，包括执行历史分页、归属、失租与当前正文）；.local/agent-tests/fd032331e71f（真实Java/PG/Redis/S3/认证SSE与文章审批浏览器）。后者复用前者验证的JAR，模型传输是显式合成，不能视为真实模型/MCP/E2B或物理设备验收。test_agent.py新增显式--skip-format-check，仅在存在无关工作树Spotless差异时跳过格式检查，不跳过单测/JDBC；无参数默认仍检查格式。本轮没有重启日常服务、提交或部署，生产开关关闭。

### 大型只读结果的模型投影

新受理任务在冻结能力目录包含 `read_execution_result` 时，模型请求可将较早、已成功且能与先行调用配对的知识搜索、收集箱读取和连接查询结果保存为不可变引用；最近四次工具结果、文章读取（包括可能的编辑基准）、审批、正式回执、未知写操作、图片和未能保存的结果保留原样。超过 8 KiB 的合格旧结果优先折叠，累计文本超过 128 KiB 软目标时也可折叠更小的合格旧结果；引用不超过 1 KiB，原始 call/output 与角色保持。实际请求未具备 reader 时不折叠，也不扩大已冻结工具权限。

结果以 owner、任务和目标轮次限制读取，原文 UTF-8 不可变，单页至多 16 KiB 且不拆码点；大结果经临时对象存储，每个 16 KiB 块独立 SHA 校验，首次保存另固定全局 SHA，旧记录首次完整校验后有围栏地补齐摘要。回执已保存时跨运行恢复原临时对象；若旧上传仅预留尚未写入且目录冲突，则本次保留原文而不折叠。结果过期后 reader 返回明确过期状态。

128 KiB 是投影目标，不是模型上下文窗口。正式模型接口返回正窗口且消息完全为文本时，服务端使用 SDK 的字符近似和工具 schema 估算检测明显超额，报 `scope_required` 并提示缩小读取范围；图片、其他多模态及未知窗口不声称经过准确容量判断。供应方通过正式 SDK 返回结构化 `context_length_exceeded` 或 HTTP 413 时也映射为同一诊断，其他未识别错误保持原分类。默认框架 compaction 仍关闭。

## 会话引用与修订

消息受理、会话事件和历史快照中的 `sentReferences` 记录发送时的权威标题、修订与用途。上下文资料的用途为 `context`，明确修改的对象为 `edit_target`。V24 之前的消息保留原始 `references` 数组，缺失用途的旧输入不回填。客户端打开文章时沿用文章读取接口的实时授权。

回答的 `usedSources` 取该目标修订阅读记录与最终回答 Markdown 引用的交集，包括跨任务打开的冻结材料。打开冻结页使用来源任务的 `sourceTaskId`。V24 将可确定修订的一版任务累计阅读登记为第一版证据，修订归属不明的历史累计值保留在材料上。候选材料仍通过 `materials` 提供。

通过 `targetRef` 或 `contextRefs` 选择文章修订时，任务冻结该修订的标题和正文。`open_reference` 从文章的不可变历史读取同一修订，读取时校验活动文章的归属。文章正式写入仍校验当前修订。收集卡片只能读取当前快照，提交已变化的卡片修订返回 `revision_conflict`，打开历史句柄时会报告原修订不可用。

`search_references`在当前账号与会话下检索已登记引用，包含冻结材料和工作区产物。当前运行已冻结的对象沿用 `m1`、`d1` 等短句柄。打开搜索返回的其他句柄时，服务端按账号、会话及引用行标识直接定位对应对象。产物读取校验来源任务、版本和摘要。

## 审批恢复与作品收口（2026-11-15）

当前模型工具 `apply_document_candidate(candidateRef)` 表达执行所引用的精确候选。AgentScope Java 2.0.5 在执行前通过原生 ASK 暂停；产品建立不可变提案，用户在界面确认后由正式业务事务完成保存。Harness 恢复原调用，TOOL 结果按同一 callId 返回权威 `status` 与完整 `receipt`；只有 `applied` 表示业务写入已经持久化。暂停期间没有“已保存”返回，发起调用本身也不构成批准。框架不重复执行业务写入，模型负责解释原调用的实际结果。

工具只保留这一执行语义，不再注册请求审批的旧名称或另加审批事实 SYSTEM 分支；动态业务回执仍是工具数据。产品权限、owner/设备校验、digest、baseRevision、正式事务及操作回执继续独立于框架状态。

作品按同一 owner、任务和目标修订收口。只有当前目标已有正式绑定作品且没有其他待处理作品时，历史上显式放弃的中间稿才不再单独阻塞。仅放弃不能完成目标；待核实、准备中、需修正、尚未绑定的就绪作品仍保留对应阻塞。对未绑定图稿最多给模型一次检查用途、绑定或显式放弃的反馈，不自动删除、批准或重派操作。这是技术状态检查，不等于证明自然语言目标中的每个独立作品诉求均已满足。


### 面向用户的结果说明

`personal-agent-v2.md` 的“用户沟通”约定同时适用于过程说明和最终回答：以目标和实际结果组织内容，保存状态依据正式回执，用文章标题说明结果。内部候选引用、参数、工具名、修订和哈希留在工具详情；用户明确要求排查或审计时提供相关证据。用户请求的代码、图源和技术解释照常提供。Web 直接呈现模型原文，不通过过滤字段或改写回答实现这项约定。提示词随应用构建加载，修改后重启生效。
