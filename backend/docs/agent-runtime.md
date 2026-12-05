# Agent 运行架构与实现

[首页](../../README.md) / [后端文档](README.md) / 架构与决策

> [!NOTE]
> 本文讲清 Java 后端 `agent` 模块是怎么跑起来的：覆盖 AgentScope `2.0.5` 接入架构、并发租约与数据库事务、预算与超时分层、服务端配置项、出站代理及持久化表结构。产品交互与前端接入见 [跨端 Agent 运行协议](../../docs/agent-runtime.md)。

## 模块结构与 AgentScope 2.0.5 接入

`agent` 模块位于 `backend/agent`，运行在 Java 25 与 Spring Boot `4.1.2` 上，不设生产总开关或功能门禁；任务是否可受理取决于当前账号是否在「设置 -> 模型服务」中完成了有效的个人模型配置。

模块内按 `interfaces` / `application` / `domain` / `infrastructure` 分层，层内按 `task`、`conversation`、`approval`、`content`、`material`、`capture`、`mcp`、`memory`、`model`、`sandbox`、`schedule`、`skill`、`serviceconfig` 职责组织：

- **统一单轨执行**：仅保留 `TaskKind.AGENT`（`kind = "agent"`），直接由主 Harness 处理问答、研究与写入协作，不再设独立分类路由或复核模型调用；模型协议仅支持无状态 `responses` 与原生 `gemini`。
- **官方发布依赖**：直接接入 Maven Central 发布的 AgentScope Java `2.0.5`（`agentscope-harness`、`agentscope-extensions-jdbc`、`agentscope-extensions-model-openai-official`、`agentscope-extensions-model-gemini`、`agentscope-extensions-sandbox-e2b`）与 `google-genai 1.58.0`，不重打包、不覆盖第三方类。
- **序列化与日志隔离**：框架、OpenAI 与 MCP SDK 使用的 Jackson 2 留在 `agent` 基础设施层；产品 HTTP 与 JSONB 保持统一 Jackson 3（`common.json.JsonUtils`）。`application.yaml` 将 `io.agentscope`、`io.modelcontextprotocol` 与 `org.apache.hc.client5.http.{wire,headers}` 日志级别固定为 `OFF`，避免原始上游错误正文或凭据进入日志。
- **提示词资源**：固定角色、能力引导与恢复提示以 Markdown 维护在 `agent/src/main/resources/agent-prompts/`，由 `AgentPromptConfiguration` 启动时校验并缓存（不热加载），详见 [提示词维护](features/agent-prompts.md)。
- **Langfuse 可观测性**：`infrastructure.engine.observability` 维护独立受管的 `OpenTelemetrySdk`（`LangfuseSdkHandle`，不注册全局 OTel）、`AgentTracer` 与最外层中间件 `LangfuseAgentMiddleware`（`order = 20000`），覆盖主对话、L2 自动压缩、派生子 Agent、固定文档工作流与 4 类后台/辅助模型入口；完整上报业务载荷并按互斥分桶拆分缓存与推理 Token，异常与凭据安全剥离，未配置或导出失败自动降级。

一次对话任务的完整运行路径如下：

1. `ConversationMessageService` 接收用户消息，在同一数据库事务内写入消息记录并原子入队，随即唤醒后台调度器。
2. `AgentWorker` 在进程内并发上限内领取租约，启动独立的守护线程续租并检查会话有效性。
3. `TaskRunner` 冻结本次任务所需的历史窗口、工具目录、预算额度与模型版本，交由 `AgentScopeEngine` 驱动 AgentScope Harness 循环执行。
4. 模型每次调用工具都统一经过 `ToolDispatcher`，在一处完成权限复核、预算扣减、执行时间线记录和审批/回执回注。
5. 框架产出最终回答后，回到 `TaskRunner` 核验交付物与回执，校验通过才推进任务为完成态并推送 SSE 事件。

## 后台调度、租约、并发与数据库事务

### 后台 Worker 与并发槽位

`agent` 模块包含五个受 Spring `SmartLifecycle` 管理的后台组件，统一由 `backend.agent.worker-enabled` 控制（缺省 `true`，仅在隔离单测/特定集成测试中关闭）：

| Worker 组件 | 并发与轮询策略 | 职责 |
| --- | --- | --- |
| `AgentWorker` | 每进程最多 `2` 个虚拟线程槽位；同会话最多 `1` 个活动任务；`TaskQueueSignal` 唤醒 + `1s` 兜底轮询 | 恢复过期租约/提案、领取待执行任务并委托 `TaskRunner` 执行 |
| `ExternalActionWorker` | 每进程最多 `2` 个虚拟线程槽位；`500ms` 轮询 | 领取已批准或 Bypass 自动入队的 `agent_external_operations` 并执行远程 MCP 写入 |
| `AgentSchedulePoller` | PostgreSQL 锁领取到期计划 | 原子写入触发消息、普通任务、唯一 `agent_schedule_occurrences` 记录与计划下一次状态 |
| `MemoryReviewWorker` | 默认每 `5s` 领取，同账号连续输入静默合并 `30s`（最多等 4 个窗口），`1m` 维护补扫，单轮执行上限 `60s` | 后台审阅对话原话与偏好观察，归并、修正或物理清理个人记忆 |
| `SandboxRecoveryWorker` | 持久 `expiring` 领取（30 秒后可重领） | 在任务行锁复核后于事务外清理已过期临时工作区检查点与孤立远端沙箱 |

### 租约守护与围栏提交

任务领取后持有 30 秒数据库租约与单调 `fence` 隔离令牌。`AgentLeaseKeeper` 运行在与阻塞模型/工具 I/O 隔离的独立虚拟定时池（2 线程）上：

1. 每 `1s` 通过 `ExecutionIdentity` 检查发起设备会话是否仍有效，并核对当前围栏内的剩余预算。
2. 每 `8s` 调用 `TaskStore.heartbeat` 续期 30 秒租约。
3. 遇到明确终止码（`unauthenticated`、`agent_lease_lost`、`agent_budget_exhausted`）立即中断工作线程；在 30 秒租约宽限期内最多容忍 `2` 次连续瞬时依赖异常，超限则以 `execution_interrupted` 终止本次运行。
4. 进入最终持久化收尾（`beginFinish`）前先关闭控制通道并清除中断位，避免虚拟线程上的 PostgreSQL 收尾连接被误中断。

产品权威数据与框架状态严格分表：`JdbcAgentStateStore` 经 `FencedAgentStateStore` 在模型/工具节点独立提交框架检查点，不构成业务事务；所有任务状态推进、提案解析、回执落库与会话事件追加都在应用层 `@Transactional` 内经 `(owner_id, task_id, goal_revision, fence)` 围栏原子提交。模型请求、S3 上传与 MCP 网络调用一律放在事务之外。跨记录账号串行化（个人记忆 `"agent.memory"`、MCP 连接 `"agent.mcp"`）委托 `OwnerLockApi` 事务级咨询锁。

### 消息入口、队列与实时 SSE

`POST /api/v1/agent/conversations/{id}/messages` 为唯一对话与任务受理入口：

- `auto` / `new_task`：在同一数据库事务内写入用户消息并原子入队（返回 HTTP 200，`resolution = task_created`），事务提交后经 `TaskQueueSignal` 立即唤醒 `AgentWorker`。
- `status_query`：零副作用直接返回 `status_reply`。
- `steer` / `resume`：核验目标任务与 `goalRevision` 后推进修订或创建新预算轮次；同 `operationId` 指纹冲突返回 `409 operation_conflict`。
- 队列操作通过 `POST /api/v1/agent/tasks/{id}/queue-action`（`withdraw` 移除等待项、`apply` 将文字补入指定运行中任务）管理；运行中任务停止通过 `POST /api/v1/agent/tasks/{id}/cancel` 先置 `stopping`，框架确认停止后置 `cancelled`。

SSE 端点 `GET /api/v1/agent/conversations/{id}/events` 输出 `Cache-Control: no-cache, no-transform` 与 `X-Accel-Buffering: no`。`ConversationEvents` 在业务事务提交后通过进程内 `EventSignal` 通知已注册观察者（回滚不通知），客户端先读快照再按 `sequence` 续传。单连接窗口最长 `25s`（空闲等待 `15s` 发送心跳，无积压时首包立即写入 `heartbeat`），最多 `64` 个并发观察者；增量事件保留 `7` 天，越界或未来游标返回 `409 agent_resync_required`。

## 预算模型与超时分层

### 执行预算与部署硬上限

新任务或显式「继续任务」的新预算轮次在受理时冻结不可变策略快照（`agent_execution_policies`）。用户可通过 `GET/PUT /api/v1/agent/execution-settings` 在部署上限内调整个人默认额度；超出部署硬上限的字段会被裁剪并在响应的 `limitedFields` 中标出：

| 预算维度 | 个人默认额度（`ExecutionLimits.defaults`） | 部署默认硬上限（`ExecutionPolicyBounds`） | 配置键（`backend.agent.execution-bounds.*`） |
| --- | --- | --- | --- |
| 主动执行时间 | `3,600,000 ms`（1 小时） | `14,400,000 ms`（4 小时） | `active-millis` |
| 模型请求次数 | `128` | `512` | `model-requests` |
| 工具调用扣减 | `512` | `2,048` | `tool-calls` |
| 输出 Token 额度 | `1,048,576` | `4,194,304` | `output-tokens` |
| 单候选内容修复 | `16` | `16` | 代码固定 |
| 单目标累计修复 | `64` | `64` | 代码固定 |

预留与结算规则：

- 模型请求与工具调用在派发前持久预留；模型生成工具参数期间的 `preparing:<tool>` 仅作展示进度，不预留额度。
- 等待审批（`waiting_confirmation`）期间释放运行租约，不计入 `activeMillis`。
- Gemini 协议在收到完整终态原始用量且口径一致时幂等结算（输出计入候选输出与 thinking）；Responses 协议在 SDK 归一化用量缺失原始字段或存在不确定性时保留整笔预留并标注来源，不以零冒充消耗。
- 思考增量（`thinking_delta`）按独立 `thinking_bytes` 预算跨恢复累计，单任务上限 `65,536` UTF-8 字节，超限仅停止记录后续思考，不中断任务。

### 超时与重试分层

| 环节 | 超时上限 | 关键行为与源码入口 |
| --- | --- | --- |
| 会话模型并发闸门等待 | `45s` | `SelectedTaskModel.MODEL_GATE_WAIT_TIMEOUT`，超时按受阻或子任务 `MODEL_GATE_TIMEOUT` 分类 |
| 单次模型调用 | `min(配置 requestTimeoutSeconds, 剩余 activeMillis)` | 默认 `180s`，官方客户端部署上界 `600s`；剩余主动时间不足 `30s` 不再派发；事件空闲默认 `90s`；Gemini 连接 `15s` / 写超时 `30s`（`AgentModelFactory`）；SDK `maxRetries=0` |
| 任务内 L2 自动压缩 | `90s` | `ContextCompactionMiddleware.COMPACTION_CALL_TIMEOUT`，单次摘要输出上限 `8,192` tokens |
| 手动会话压缩 | 闸门 `15s` + 调用 `min(72s, requestTimeoutSeconds)` | `AgentConversationCompactionSummarizer` |
| 派生子 Agent | `min(父剩余时间, clamp(requestTimeoutSeconds * 2, 300s, 600s))` | `DelegateTasksTool`，单子任务最多 `12` 轮迭代 |
| 受控 MCP 写入 | 单次后台派发预留 `60s` | `ExternalActionWorker`，明确未派发才释放时间预留 |
| MCP 目录发现 | 整体 `15s` | 最多 `20` 页、`256` 工具、累计 `1 MiB`、单响应 `512 KiB` |
| 后台记忆归并 | 单轮 `60s` | `MemoryReviewWorker` |

模型输出因长度截断（`model_output_limit`）时会整批丢弃该次工具调用，并在框架检查点安全且无挂起调用时允许在同一次运行内自动恢复一次（截断 `write_file` 且目标明确时收敛为局部编辑）；请求超时（含上游 HTTP 408/504/524）置 `model_request_timeout` 暂停，流中断置 `model_stream_interrupted`，均保留既有进度待用户继续。

## 工具执行、审批模式与恢复边界

### 权威工具目录与候选写入

任务受理时按账号能力冻结工具目录、审批角色、作品类型、MCP 范围与已启用个人技能版本，后续恢复沿用同一快照，不隐式继承新授权。核心能力包括：

- **知识与收集读取**：`search_knowledge`、`read_document`、`get_document_capabilities`、`read_document_blocks`、`read_block_source`、`read_capture`、`search_references`、`open_reference`、`read_execution_result`。文章与收集材料在首次读取或显式 `contextRefs` 提交时冻结（普通材料上限 `64 KiB`，Tavily 完整网页上限 `1 MiB`，单任务最多 `20` 份；超过 `16 KiB` 经稳定操作键存入私有 S3），按 `12,000` UTF-16 字符连续分页阅读。
- **文档新建与编辑候选**：`prepare_document_create`、`prepare_document_edit`、`inspect_document_candidate`、`revise_document_candidate`、`discard_document_candidate`、`apply_document_candidate` 及作品工具 `prepare_document_artifact`、`inspect_document_artifact`。新建与编辑候选复用 `KnowledgeApi.parseMarkdown`（CommonMark 解析）或原生块操作生成合法 `schemaVersion=4` 正文，支持在沙箱 Markdown 中通过 `![alt](dontskb-artifact:<ref>)` 嵌入已准备好的 Mermaid / draw.io / HTML 作品，并在正式提交事务中原子绑定 `DocumentArtifacts`（详见 [原生语义与作品准备](features/agent-rich-content.md)）。
- **交互确认（`ask_user`）**：`UserInputTools` 基于 AgentScope 原生 `ToolBase` 与 `ToolSuspendException`（原因 `waiting_user_input`）将结构化问题集持久化为 `user_input` 提案并挂起任务，用户通过 `POST /api/v1/agent/proposals/{id}/respond` 提交选择或自定义答复后唤醒原任务续跑。
- **按需 E2B 沙箱与交付核验**：配置 E2B 后装配受限远端文件与执行工具；`DemandSandbox` 在首次工具 I/O 时才创建远端实例，命令前后保存工作区检查点；用户要求生成可下载文件时需调用 `publish_workspace_output` 发布正式产物（详见 [E2B 代码执行与可复用作品](features/agent-sandbox.md)）。

### 默认审批与 Bypass 模式（V26）

账号默认审批模式由 `GET/PUT /api/v1/agent/approval-settings` 管理，单个会话可通过 `PUT /api/v1/agent/conversations/{id}/approval-mode` 在 `default` 与 `bypass` 间切换并推送 `approval_mode_changed` SSE 事件。任务受理时可校验 `expectedApprovalMode` 防止并发切换造成误执行。

| 写入或交互类型 | `default` 模式 | `bypass` 免审批模式 |
| --- | --- | --- |
| 文档新建 / 编辑（`apply_document_candidate`） | 暂停为 `document_create` / `document_edit` 提案，等待用户确认 | 在运行租约内调用 `ProposalDecisions.autoApplyDocument` 自动落库，标记 `auto_approved=true`；仍严格执行 `baseRevision` CAS，若正文已发生并发改动则标为 `CONFLICTED` 并中断任务，不覆盖他人编辑 |
| 收集条目新建（`create_capture_note`） | 无有效会话收集授权时暂停为 `capture_note` 提案 | 跳过会话收集授权直接自动落库并写入权威回执 |
| 受控 MCP 写操作（`prepare_connection_action`） | 暂停为 `mcp_action` 提案，确认后入队后台执行 | 标记 `auto_approved=true`，在任务原子切换至 `WAITING_CONFIRMATION` 并释放租约的同一事务内自动入队 `agent_external_operations` 交由 `ExternalActionWorker` 执行 |
| 向用户提问（`ask_user`）与 MCP 权限申请（`request_mcp_access`） | 暂停等待用户回复或授权 | **保持暂停**，永不绕过人工决定 |

改前恢复与长文分段续改：每次自动或人工确认的文档编辑均在提案与回执中记录修改前 `baseRevision` 及写入后的新 `revision`，知识库同事务保留不可变历史快照，用户可随时通过 `POST /api/v1/documents/{id}/versions/{revision}/restore` 一键恢复至改前版本；长文分段编辑通过 `EditCheckpoint`（`Saved` + `ReviewableEdit`）与分段序号校验跟踪已保存段与后续段意图，避免超时重跑时重复覆盖已保存分段。

## 上下文治理、子 Agent、分层记忆、定时与分支

### 四层上下文压缩（V29）

AgentScope `2.0.5` 内置 `CompactionMiddleware` 会写入宿主磁盘、吞没租约/预算异常且遗漏部分 OpenAI 413 / Gemini 超窗错误，因此正式任务关闭框架内置压缩与内置溢出恢复，改由自有四层体系治理（完整设计见 [上下文压缩设计](../../docs/designs/agent-context-compaction.md)）：

1. **L1 微压缩（`ToolResultProjection`）**：仅对父任务内较早且已成功的只读/可恢复工具结果折叠为带 `resultRef` 与 160 字符 `preview` 的存根（单条超 `8 KiB` 优先，父任务软上限 `96 KiB` / `128 KiB` 投影目标，原文 UTF-8 不可变分块 `16 KiB` 校验并可通过 `read_execution_result` 回读）；永不折叠最近 4 次工具结果、错误、图片、编辑基准、提案、审批与正式回执。
2. **L2 任务内自动摘要（`ContextCompactionMiddleware`）**：以 `ORDER = 5000` 挂载于 `onReasoning`（早于 `TaskExecutionMiddleware` 的 `10000`），通过官方 `RuntimeContext.resolveAgentState(ctx, agent).contextMutable()` 原地写回压缩结果，零宿主文件写入；将含 `ToolUseBlock` 的助手消息与其紧随 `ToolResultBlock` 视为不可拆分原子单元，记录 `ExecutionItemKind.COMPACTION` 时间线项；同时提供单次应急超窗兜底重试。
3. **手动会话压缩**：`POST /api/v1/agent/conversations/{id}/compactions` 幂等生成交接摘要并写入 `agent_conversation_compactions` 锚点与 `compaction_summary` 分割消息；后续任务领取时 `ConversationHistory.freeze` 直接以最新锚点摘要替代更早轮次（无锚点时保留最近至多 12 轮、24,000 字符原文及再往前 10 项任务摘要）。
4. **统一窗口目录（`ModelContextWindowPolicy`）**：解析优先级为「模型配置显式 `contextWindowTokens` ->（仅发送前预检）SDK 上报正窗口 -> 内嵌类路径目录 `/agent-models/context-windows.json` -> 模型族前缀规则 -> 默认 `500,000` tokens」。主动压缩触发线统一为有效输入窗口的 `80%`，尾部保留比例 `20%`（上限 `24,000` tokens）。

### 派生子 Agent（V15 / V28）

主任务通过 `delegate_tasks` 派发有序 `assignments`（单批最多 `3` 项，单 `goalRevision` 累计最多 `9` 项，修订内 `ordinal` 上限 `24`；唯一索引 `uq_agent_delegated_tasks_active_fp` 仅约束 `running`/`succeeded`，允许失败或取消后重派）。`DelegateTasksTool` 直接通过 AgentScope `2.0.5` 的 `ReActAgent.streamEvents(...)` 驱动内存态子 Agent：

- 子工具目录严格取父任务冻结权限与只读集合（`search_knowledge`、`read_document`、`read_capture`、`search_references`、`open_reference`、`read_execution_result`）的交集，不授予任何写、外网、MCP 或记忆修改能力。
- 兄弟子任务彼此隔离消息历史，共用父会话模型、并发闸门与执行预算，并开启 `ToolResultProjection`。单次正文超 `4,000` 字时写入 `ExecutionResults` 得 `fullResultRef` 并显式标 `truncated=true`。
- 实时步骤写入 `agent_delegated_task_steps` 并递增单调 `trace_version`；主会话快照/SSE 仅推轻量摘要，客户端按需调 `GET /api/v1/agent/tasks/{id}/delegated/{childId}?afterStep=` 拉取增量轨迹。
- `POST /api/v1/agent/tasks/{id}/delegated/{childId}/cancel` 通过进程内 `ActiveDelegatedRunRegistry` 精准停止指定子任务，不影响父任务与兄弟项；父任务取消或失租时运行中子项转为 `parent_cancelled`。详见 [派生子 Agent 设计](../../docs/designs/agent-subagents.md)。

### 分层记忆、定时任务与分支对话

- **分层记忆（V11 / V12 / V21 / V22）**：工作记忆取当前会话冻结窗口；情景记忆基于 PostgreSQL 终态任务与交付检索；个人偏好以 `agent_memories` 与 `agent_preference_observations` 为权威源，通过 AgentScope `MemoryGetTool` / `MemorySaveTool` 端口接入，每次模型调用按账号与范围临时装入有界偏好，不写框架持久副本。`MemoryReviewWorker` 按静默窗口后台归并并支持用户手工修改保护，详见 [分层记忆设计](../../docs/designs/agent-layered-memory.md)。
- **原会话定时任务（V19 / V24 / V25）**：主 Agent 通过 `manage_schedule` 创建单次或五段 cron 计划（带 IANA 时区），客户端可经会话或账号级接口分页查看与 CAS 修改。`AgentSchedulePoller` 通过数据库锁幂等领取到期项，绑定创建/恢复时的设备会话；到期任务按执行当时的模型、预算与审批模式运行，不继承创建任务的临时收集授权或 MCP 快照，且定时触发的任务禁止再建新计划。
- **分支对话（V20 / V25 / V29）**：`POST /api/v1/agent/conversations/{id}/forks` 按幂等 `operationId` 与消息锚点冻结截至该位置的可见文字到新会话的 `agent_fork_messages`（保留 `message_kind` 以继承压缩分割边界），源会话的提案、收集授权与任务回执不跨越到分支。

## 经审批的外部服务操作

受控远程写入工具使用 AgentScope `2.0.5` 的 `McpTool`（写工具 `readOnly=false`）与原生 ASK 边界，所有远端写入与查询均受服务端业务 ACL 约束（远端 `readOnlyHint` 仅作提示，不授予只读权限）：

1. 任务通过 `list_connection_tools` 或 `list_connection_actions` 从已授权范围获取至多 `5` 个原生 MCP 工具定义；缺少范围时经 `request_mcp_access` 暂停等待用户选择连接与业务范围（GitHub 按批准仓库校验，自定义服务器按连接校验）。
2. `prepare_connection_action` 冻结端点、工具契约、完整原生参数及防篡改摘要；`default` 模式需人工确认，`bypass` 模式自动标记并在任务进入 `WAITING_CONFIRMATION` 时同事务入队 `agent_external_operations`。
3. `ExternalActionWorker` 领取租约后在确认、领取与实际 HTTP 派发边界逐次复核账号、设备会话、连接状态与授权范围；发送前预留 1 次工具调用与最多 `60s` 主动时间。
4. 响应丢失、工具报错或运行中断均保留 `unknown` 状态，绝不自动重派写请求，由用户在远端核实。GitHub `issue_write` 缺失标准资源链接时，仅将匹配已批准仓库与目标的真实返回 URL 映射为可打开链接。

## MCP部署配置与密钥

内置 GitHub 连接指向官方托管 MCP 服务；自定义连接支持公开 HTTPS Streamable HTTP（或显式配置 SSE）端点，底层经 `PinnedMcpHttpClient` / `BoundedMcpHttpClient` 固定解析后的公开 IP、验证原域名证书并禁止自动重定向（支持走账号出站代理）。部署也可在 `backend.agent.mcp.profiles` 中预置固定端点与 `read-tools` / `write-tools` 白名单。

| 环境变量 / 配置项 | 说明 |
| --- | --- |
| `BACKEND_AGENT_MCP_MASTER_KEY_V1` | Base64 32 字节加密主密钥（对应 `backend.agent.mcp.master-keys.v1`），默认回退 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY`；轮换时通过 `backend.agent.mcp.master-keys.<ver>` 保留旧版本 |
| `BACKEND_AGENT_MCP_OAUTH_CALLBACK_URL` | 公网可访问的 OAuth 回调地址（`backend.agent.mcp.oauth.callback-url`） |
| `BACKEND_AGENT_MCP_GITHUB_CLIENT_ID` / `SECRET` | GitHub OAuth App 凭据（未配置时可使用个人访问令牌接入） |
| `BACKEND_AGENT_MCP_GITHUB_OAUTH_SCOPES` | GitHub OAuth 权限范围，默认 `public_repo` |

OAuth 使用一次性 `state`（`agent_mcp_oauth_states`）、PKCE S256 与短时回调，支持供应商签发的 refresh token，详见 [连接与授权设计](../../docs/designs/agent-mcp-connections.md)。

## 应用配置项、出站代理与持久化表结构

### 服务端配置项汇总

模型端点、模型名、API Key，以及 Tavily、E2B（含模板 ID）与出站代理（`outbound_proxy`）均在应用内按账号加密配置，不读取旧部署环境变量（详见 [个人模型服务设置](features/model-settings.md) 与 [工具服务设置](features/tool-service-settings.md)）。部署层面仅管理以下基础设施密钥与运行边界：

| 环境变量 / 属性键 | 默认值 | 含义 |
| --- | --- | --- |
| `BACKEND_AGENT_CREDENTIAL_MASTER_KEY` | 无（配置个人密钥必填） | Base64 32 字节 AES-256-GCM 主密钥，加密账号模型与工具服务 Key（按 AAD 命名空间隔离），须跨部署保留 |
| `BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY` | 空（启用 E2B 必填） | 独立 32 字节主密钥，加密 E2B 沙箱运行状态，不得复用模型密钥 |
| `BACKEND_AGENT_ALLOW_LOOPBACK_HTTP` | `false` | 仅受控测试允许字面量 `127.0.0.1` / `[::1]` 的 HTTP 模型地址 |
| `backend.agent.worker-enabled` | `true` | 控制五个后台 Agent Worker 启停，生产保持开启，仅特定测试显式关闭 |
| `backend.agent.execution-bounds.*` | 见上表 | 部署者可下调的 `active-millis` / `model-requests` / `tool-calls` / `output-tokens` 硬上限 |
| `backend.agent.memory-review.*` | `poll-delay=5s`, `quiet-period=30s`, `maintenance-interval=1m` | 后台分层记忆审阅轮询与静默窗口参数（`quiet-period` 上限 `5m`） |
| `backend.agent.skills.allow-loopback-http` | `false` | 仅集成测试允许从回环 HTTP 导入技能 URL |
| `LANGFUSE_BASE_URL` / `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` | 空（未配全即关闭） | 可选 Langfuse Cloud OTLP/HTTP（`/api/public/otel/v1/traces`，`x-langfuse-ingestion-version: 4`）全链路追踪配置，亦支持 `BACKEND_AGENT_LANGFUSE_*` 与 `LANGFUSE_TRACING_ENVIRONMENT` / `BACKEND_AGENT_LANGFUSE_ENABLED`；独立 `OpenTelemetrySdk` 异步直连上报主/子 Agent 与全部后台模型调用，非法或异常自动降级为 `no-op` 不阻断业务，凭据不进入 Span 与日志 |

### 出站代理路由（`OutboundProxyResolver`）

当账号在工具服务设置中启用 `outbound_proxy`（配合 `ops/cf-proxy` Cloudflare Worker）时，`common.net.OutboundProxyConfig` 提供两条受控出站路径：

- **通用 API 中继（`/proxy?url=...`，鉴权头 `X-Proxy-Authorization: Bearer <token>`）**：用于按服务商显式启用代理的 **Gemini** 模型传输（`AgentModelFactory` 受控 OkHttp 拦截器）、**Tavily** 联网工具（`TavilyClient`）、远程 **MCP** 连接（`McpGateway`），以及 **E2B** 沙箱控制面与会话传输（`E2bControlClient` / `E2bRuntime` 的 `E2bProxyRelayInterceptor`）。
- **只读网页抓取（`/fetch?url=...`，鉴权头 `Authorization: Bearer <token>`）**：用于技能 URL 导入（`AgentSkills`）与收集模块安全抓取（`SafeWebFetcher`）。
- **直连说明**：OpenAI Responses 协议沿用官方 `OpenAIResponsesChatModel` 公开 Builder 默认传输（`ADR 0014`），固定 `store=false`，不经过此出站代理。

### 核心持久化表结构（V1 基线 + V2 至 V29 增量）

所有新库由 `V1__initial_schema.sql` 初始化基础表，并顺序应用 `V2` 至 `V29` 增量迁移：

| 领域 | 核心表 | 演进来源 |
| --- | --- | --- |
| 会话、任务、流与执行项 | `agent_conversations`、`agent_conversation_messages`、`agent_tasks`、`agent_runs`、`agent_events`、`agent_execution_items`、`agent_execution_policies`、`agent_model_request_bindings`、`agent_model_reservations`、`agent_completion_checks` | V1 基线 + V4/V5/V6/V10/V16/V18/V24/V27/V29 |
| 审批、确认与外部写入 | `agent_proposals`、`agent_approval_settings`、`agent_approval_settings_operations`、`agent_external_operations`、`agent_capture_grants` | V1 基线 + V3（`user_input`）/V26（Bypass） |
| 模型服务商与配置 | `agent_model_providers`、`agent_model_provider_versions`、`agent_model_provider_operations`、`agent_model_profiles`、`agent_model_configuration_versions`、`agent_conversation_models` | V1 基线 + V7 |
| 沙箱、工作区与个人技能 | `agent_workspace_checkpoints`、`agent_workspace_output_versions`、`agent_skills`（R2 bundle） | V1 基线 + V2/V9 |
| 分层记忆与后台归并 | `agent_memories`、`agent_memory_settings`、`agent_preference_observations`、`agent_memory_reviews`、`agent_memory_review_backfill` | V1 基线 + V11/V12/V21/V22 |
| 远程 MCP 与授权 | `agent_mcp_connections`、`agent_mcp_oauth_states`、`agent_mcp_business_grants` | V1 基线 + V13/V14 |
| 派生子 Agent | `agent_delegated_tasks`、`agent_delegation_calls`、`agent_delegated_task_steps` | V15 + V28 |
| 定时、分支与上下文压缩 | `agent_schedules`、`agent_schedule_occurrences`、`agent_schedule_calls`、`agent_fork_messages`、`agent_conversation_compactions` | V19/V20/V24/V25/V29 |
| 框架检查点 | `JdbcAgentStateStore` 专用状态表（关闭自动建表，经 `FencedAgentStateStore` 读写） | V1 基线 |

## 验证入口

快速单测与完整隔离验收命令、场景清单及隔离原则统一维护在 [测试与可测性](testing.md)：

```bash
./mvnw -pl agent -am test
python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario all --skip-browser
```

所有数据库验收均创建本次专用 PostgreSQL / Redis / S3 并显式注入 `TEST_DATABASE_URL`，不读取日常 `.env` 或生产凭据。
