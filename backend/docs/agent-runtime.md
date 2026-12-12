# Agent 在 Java 后端怎样运行

[后端文档](README.md) / [一次改稿的源码导读](../../docs/internal-agent.md) / [前后端通信图解](../../docs/agent-protocol.md) / [跨端协议参考](../../docs/agent-runtime.md)

从收到消息到写入文章，有三处边界值得先看。HTTP 请求负责受理，后台任务持有执行权，业务服务有权决定一次写入能否提交。追查一条请求时，先按会话和任务找到当前状态，再沿下面的调用关系定位到负责的代码。

## 模块结构与 AgentScope 2.0.5 接入

[agent 模块](../agent/src/main/java/com/donts/backend/agent/)和知识库、收集、博客一起运行在 Java 25 与 Spring Boot 应用里。API 和 SSE 在 `interfaces`，用例与端口在 `application`，任务状态与业务规则在 `domain`，框架、模型适配、持久化与调度在 `infrastructure`。

| 阶段 | 代码入口 | 关键职责 |
| --- | --- | --- |
| 受理 | [ConversationMessageService](../agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationMessageService.java) · [CapabilityAdmission](../agent/src/main/java/com/donts/backend/agent/application/capability/CapabilityAdmission.java) | 幂等校验，确定任务可用能力，在同一事务保存用户消息与排队任务。提交后唤醒调度器。 |
| 领取 | [AgentWorker](../agent/src/main/java/com/donts/backend/agent/infrastructure/execution/task/AgentWorker.java) · [TaskRunner](../agent/src/main/java/com/donts/backend/agent/application/execution/TaskRunner.java) | 领取租约，准备历史与输入。普通任务进入主引擎，收集整理和文章改图等固定工作流有专门执行路径。 |
| 模型循环 | [AgentScopeEngine](../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/AgentScopeEngine.java) · [HarnessFactory](../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/HarnessFactory.java) · [LeaseStream](../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/LeaseStream.java) | 装配 `HarnessAgent`、模型、工具和状态存储，消费 `streamEvents`，处理暂停与恢复。 |
| 写入与恢复 | [DocumentAuthoringService](../agent/src/main/java/com/donts/backend/agent/application/content/DocumentAuthoringService.java) · [ProposalDecisions](../agent/src/main/java/com/donts/backend/agent/application/approval/ProposalDecisions.java) · [ApprovalResumption](../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/checkpoint/ApprovalResumption.java) | 编译并预览改稿，固定提案，按确认结果提交或拒绝。恢复时按原工具调用 ID 回填回执。 |
| 收尾 | [TaskDelivery](../agent/src/main/java/com/donts/backend/agent/application/execution/TaskDelivery.java) | 核对引用、写入与实际交付，更新任务结果和进度。 |

### 工具如何进入模型循环

[LeaseStream](../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/LeaseStream.java) 按任务的工具目录装配两类实现。

- [AgentScopeToolBridge](../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/AgentScopeToolBridge.java) 把应用层工具接入框架，由 [ToolDispatcher](../agent/src/main/java/com/donts/backend/agent/application/execution/tool/ToolDispatcher.java) 调用注册的处理器。
- [DocumentAuthoringTools](../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/contentedit/DocumentAuthoringTools.java) 等直接按框架工具接口注册。[TaskExecutionMiddleware](../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/TaskExecutionMiddleware.java) 在 `onActing` 检查调用，并用已交给分发器的工具名区分计费和跟踪职责，避免同一次调用重复扣减。

### 依赖与运行资源

- **依赖**由 [Maven 配置](../pom.xml)固定版本。模型适配支持无状态 OpenAI Responses 与原生 Gemini，框架使用 AgentScope Java 2.0.5 的 Harness、JDBC、模型和 E2B 扩展。

- **序列化与日志隔离**：框架、OpenAI 与 MCP SDK 使用的 Jackson 2 留在 `agent` 基础设施层；产品 HTTP 与 JSONB 保持统一 Jackson 3（`common.json.JsonUtils`）。`application.yaml` 将 `io.agentscope`、`io.modelcontextprotocol` 与 `org.apache.hc.client5.http.{wire,headers}` 日志级别固定为 `OFF`，避免原始上游错误正文或凭据进入日志。
- **提示词**在[资源目录](../agent/src/main/resources/agent-prompts/)。先读[主提示词](../agent/src/main/resources/agent-prompts/core.md)，再按场景读能力片段、交付检查与固定工作流。资源在启动时加载，见[维护与验证](features/agent-prompts.md)。
- **Langfuse 可观测性**：`infrastructure.engine.observability` 维护独立受管的 `OpenTelemetrySdk`（`LangfuseSdkHandle`，不注册全局 OTel）、`AgentTracer` 与最外层中间件 `LangfuseAgentMiddleware`（`order = 20000`），覆盖主对话、L2 自动压缩、派生子 Agent、固定文档工作流与 4 类后台/辅助模型入口；通过 `MeasuredAgentTools` 按 Reactor `ContextView` 与 `callId` 在工具 Span 精准记录 `dontskb.tool.actual_duration_ms`（并行批次不污染父 Agent Span），`ToolSuspendException` 挂起记为 `LEVEL_DEFAULT` + `awaiting_approval`（不误报错误），按互斥分桶拆分缓存与推理 Token，异常与凭据安全剥离，未配置或导出失败自动降级。

## 后台调度、租约、并发与数据库事务

### 后台 Worker 与并发槽位

五个 Worker 实现 Spring `SmartLifecycle`。另有一个定时轮询器通过 `@Scheduled` 调用计划投递用例。它们都受 `backend.agent.worker-enabled` 控制，默认启用。

| Worker 组件 | 并发与轮询策略 | 职责 |
| --- | --- | --- |
| `AgentWorker` | 每进程最多 `2` 个虚拟线程槽位；同会话最多 `1` 个活动任务；`TaskQueueSignal` 唤醒 + `1s` 兜底轮询 | 恢复过期租约/提案、领取待执行任务并委托 `TaskRunner` 执行 |
| `ExternalActionWorker` | 每进程最多 `2` 个虚拟线程槽位；`500ms` 轮询 | 领取已批准或 Bypass 自动入队的 `agent_external_operations` 并执行远程 MCP 写入 |
| [AgentSchedulePoller](../agent/src/main/java/com/donts/backend/agent/infrastructure/execution/schedule/AgentSchedulePoller.java) | 每轮结束后间隔 1 秒再轮询 | 锁定到期计划，投递触发消息与普通任务，推进计划状态 |
| [MemoryEmbeddingWorker](../agent/src/main/java/com/donts/backend/agent/infrastructure/execution/embedding/MemoryEmbeddingWorker.java) | 空闲时每 5 秒轮询，支持唤醒 | 为启用语义检索的账号建立记忆与情景索引，清理已撤销记忆的向量 |
| `MemoryReviewWorker` | 默认每 `5s` 领取，同账号连续输入静默合并 `30s`（最多等 4 个窗口），`1m` 维护补扫，单轮执行上限 `60s` | 后台审阅对话原话与偏好观察，归并、修正或物理清理个人记忆 |
| `SandboxRecoveryWorker` | 持久 `expiring` 领取（30 秒后可重领） | 在任务行锁复核后于事务外清理已过期临时工作区检查点与孤立远端沙箱 |

### 无锁租约取消与围栏提交

任务领取后持有 30 秒数据库租约与单调 `fence` 隔离令牌。`AgentLeaseKeeper` 运行在与阻塞模型/工具 I/O 隔离的独立虚拟定时池（2 线程）上：

1. 每 `1s` 通过 `ExecutionIdentity` 检查发起设备会话是否仍有效，并调用 `TaskBudgetStore.remainingReadOnly(lease)`（**纯只读 `SELECT`，零 `SELECT ... FOR UPDATE` 行锁**）核对剩余预算。
2. 每 `8s` 调用 `TaskStore.heartbeat` 续期 30 秒租约。
3. `AgentWorker.execute` 为本次运行维护纯内存 `AtomicBoolean` 与 Reactor `Sinks.One<Void>` 取消信号（`RunControl.cancelSignal()`）；`RunControl.keepRunning()` 零 DB 查询纯内存判断，`LeaseStream.runPhase` 直接 `.takeUntilOther(control.cancelSignal())`（已彻底移除每秒 `Flux.interval` 查库与 `Thread.interrupt()` 导致的 JDBC 连接中断）。遇到明确终止码（`unauthenticated`、`agent_lease_lost`、`agent_budget_exhausted`）或停止信号时发出 `cancelSignal` 并按需中断；在 30 秒租约宽限期内最多容忍 `2` 次连续瞬时依赖异常，超限则以 `execution_interrupted` 终止本次运行。
4. 进入最终持久化收尾（`beginFinish`）前先关闭控制通道并清除中断位，避免虚拟线程上的 PostgreSQL 收尾连接被误中断。

产品权威数据与框架状态严格分表：`JdbcAgentStateStore` 经 `FencedAgentStateStore` 在模型/工具节点独立提交框架检查点，不构成业务事务；所有任务状态推进、提案解析、回执落库与会话事件追加都在应用层 `@Transactional` 内经 `(owner_id, task_id, goal_revision, fence)` 围栏原子提交。模型请求、S3 上传与 MCP 网络调用一律放在事务之外。跨记录账号串行化（个人记忆 `"agent.memory"`、MCP 连接 `"agent.mcp"`）委托 `OwnerLockApi` 事务级咨询锁。

### 消息入口、队列与实时 SSE

`POST /api/v1/agent/conversations/{id}/messages` 为唯一对话与任务受理入口：

- `auto` / `new_task`：在同一数据库事务内写入用户消息并原子入队（返回 HTTP 200，`resolution = task_created`），事务提交后经 `TaskQueueSignal` 立即唤醒 `AgentWorker`。成对传入 `replaceTaskId` 与 `replaceTaskRevision` 时由 `MybatisTaskReplaceStore` 在同一会话锁事务内完成最近一轮准入校验、`waiting_confirmation` 提案作废与 `fence` 递增、软标记 `superseded_by_task_id`、待回顾记忆与旧情景向量清理、首轮占位标题与 `auto_titled_task_id` 重置，并返回 `resolution = task_replaced` 与 `supersededTaskId`（单会话未替换上限 100、总任务行硬上限 300）。
- `status_query`：零副作用直接返回 `status_reply`。
- `steer` / `resume`：核验目标任务与 `goalRevision` 后推进修订或创建新预算轮次；同 `operationId` 指纹冲突返回 `409 operation_conflict`。
- 队列操作通过 `POST /api/v1/agent/tasks/{id}/queue-action`（`withdraw` 移除等待项、`apply` 将文字补入指定运行中任务）管理；运行中任务停止通过 `POST /api/v1/agent/tasks/{id}/cancel` 先置 `stopping`，框架确认停止后置 `cancelled`。

SSE 端点 `GET /api/v1/agent/conversations/{id}/events` 输出 `Cache-Control: no-cache, no-transform` 与 `X-Accel-Buffering: no`。`ConversationEvents` 在业务事务提交后通过进程内 `EventSignal` 通知已注册观察者（回滚不通知），客户端先读快照再按 `sequence` 续传。[事件控制器](../agent/src/main/java/com/donts/backend/agent/interfaces/http/conversation/AgentEventsController.java)按 `24s` 轮换连接（空闲等待 `15s` 发送心跳，无积压时首包立即写入 `heartbeat`），最多 `64` 个并发观察者；增量事件保留 `7` 天，越界或未来游标返回 `409 agent_resync_required`。

## 预算模型与超时分层

### 执行预算与部署硬上限

新任务或显式「继续任务」的新预算轮次在受理时冻结不可变策略快照（`agent_tasks.attributes.executionPolicies` 按 `budget_epoch` 取值，见 [TaskMapper](../agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskMapper.java)）。用户可通过 `GET/PUT /api/v1/agent/execution-settings` 在部署上限内调整个人默认额度；超出部署硬上限的字段会被裁剪并在响应的 `limitedFields` 中标出：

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
| 单次模型调用 | `min(配置 requestTimeoutSeconds, 剩余 activeMillis)` | 默认 `180s`，官方客户端部署上界 `600s`；剩余主动时间不足 `30s` 不再派发；事件空闲默认 `90s`；Gemini 连接 `15s` / 写超时 `30s`（`AgentModelFactory`），`GeminiVisualFormatter` 在 `reasoningSummary=true` 时注入 `ThinkingConfig.includeThoughts(true)` 实时思考流保活；SDK `maxRetries=0`，`SelectedTaskModel` 仅在 `!emittedAnyChunk` 且遇 524/502/503/429/连接超时时以全新 `requestId` 最多指数退避重试 `2` 次（`2s`、`5s`） |
| 任务内 L2 自动压缩 | `90s` | `ContextCompactionMiddleware.COMPACTION_CALL_TIMEOUT`，单次摘要输出上限 `8,192` tokens |
| 手动会话压缩 | 闸门 `15s` + 调用 `min(72s, requestTimeoutSeconds)` | `AgentConversationCompactionSummarizer` |
| 派生子 Agent | `min(父剩余时间, clamp(requestTimeoutSeconds * 2, 300s, 600s))` | `DelegateTasksTool`，单子任务最多 `12` 轮迭代 |
| 受控 MCP 写入 | 单次后台派发预留 `60s` | `ExternalActionWorker`，明确未派发才释放时间预留 |
| MCP 目录发现 | 整体 `15s` | 最多 `20` 页、`256` 工具、累计 `1 MiB`、单响应 `512 KiB` |
| 后台记忆归并 | 单轮 `60s` | `MemoryReviewWorker` |

模型流在零输出前遇到 HTTP `524`/`502`/`503`/`429` 或瞬态连接超时时，由 `SelectedTaskModel` 释放旧请求并以全新 `requestId` 与独立 Langfuse `GENERATION` Span 最多重试 2 次；一旦已发射任意有效分片即禁止自动重试（避免重复流输出）。超时或流中断时保留既有进度，且只要沙箱无致命故障仍热保活 `parkIdle`（3 分钟），方便用户点击「继续任务」秒级复用原沙箱。

## 工具目录、无状态文档直写与单跳审批

### 按任务限制工具和动作

任务受理时由 `CapabilityAdmission` 按账号实际配置冻结工具目录、审批角色、作品能力、MCP 范围与可用技能版本，后续恢复沿用同一快照，不隐式扩权。工具名、显示信息和准入校验分别由 `AgentToolNames`、`AgentToolCatalog` 和 `TaskToolCatalog` 维护。

[ModelToolCatalog](../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/ModelToolCatalog.java) 在模型调用前给已准入的工具和嵌套字段固定顺序，减少不同进程生成的[请求前缀差异](features/agent-prompts.md#同一个任务为什么工具定义要保持稳定)。每轮只给模型发送当前可见的工具定义，保留字段约束与数组顺序。管理工具[按需加载](features/agent-prompts.md#管理工具怎样按需加载)，注册表与任务权限不随加载而变化。

`executionInputs.readOnly` 优先于 Bypass。准入时或收紧权限时，`CapabilitySnapshot` 只保留 `ReadOnlyPolicy` 允许的查询。[ToolActionSchema](../agent/src/main/java/com/donts/backend/agent/application/execution/tool/ToolActionSchema.java) 从允许的查询动作生成混合工具的只读参数表，`AgentScopeToolBridge` 发布该视图，`ToolDispatcher` 在执行前独立复核参数。只读限制随任务持久化，提案存储层再检查任务状态，记忆回顾也排除这些任务。以下目录描述普通任务。

- **核心工具（默认准入 13 个，定时触发任务移除 `manage_schedule` 后剩 12 个）**：
  - 文档读写：[`read_doc`](features/agent-prompts.md#从搜索结果读到一段正文)（默认概览，可按目录、章节、关键词、Markdown、大纲或单块读取）、`write_doc`（无状态一步建文）、`edit_doc`（6 种局部编辑原语 `replace_text`/`replace_block`/`insert_after`/`insert_before`/`delete_block`/`edit_table`）。
  - 知识与引用：`search`（按非空关键词检索文档、收集卡片和会话引用，返回 `handle` 及可用的 `sourceUrl`）、`read_ref`（按 `handle`/`captureId`/`documentId` 32 KiB 分页读取并透传 `sourceUrl`）。
  - `tool_search` 支持按名称或用途发现管理工具和已授权的外部工具。以上 5 个工具，加上 `tool_search`、`ask_user`、`delegate_tasks`，构成首轮可见的 8 个核心工具。
  - 按需加载的管理工具包括下列 4 个以及 `manage_schedule`。
    - `capture`：收集箱只读查询（`list`/`stats`/`get`/`list_tags`）与 11 项可逆写操作（`create`/`update`/`add_entry`/`update_entry`/`delete_entry`/`add_tag`/`remove_tag`/`trash`/`restore`/`promote`/`refresh_snapshot`）。
    - `manage_doc`：文档树/标签/双向链接/版本/回收站/附件只读查询（`tree`/`tags_list`/`doc_tags`/`links`/`versions`/`version_detail`/`attachments_list`/`trash_list`）与 11 项可逆写操作（`move`/`create_tag`/`rename_tag`/`set_tags`/`checkpoint`/`restore_version`/`favorite`/`trash`/`restore`/`attach_asset`/`detach_asset`）。
    - `manage_blog`：博客与分享只读查询（`list`/`get`/`tags_list`/`share_list`）、3 项可逆内部写操作（`unpublish`/`update_meta`/`share_revoke`）与 2 项高敏对外操作（`publish`/`share_create`，强制人工显式确认）。
    - `workspace`：工作区只读查询（`activity`/`navigation`/`preferences_get`/`skills_list`/`conversations_list`/`references_list`/`schedules_list`）与 2 项可逆写操作（`preferences_update`/`skill_save`）；`activity` 经由 `WorkspaceActivityPort` 与 `backend-app` 适配器解耦，严禁暴露认证/会话/凭据/审批模式切换。
  - `manage_schedule` 管理本会话的定时计划。
- **条件挂载（最多 11 个）**
  - `render_diagram`：仅账号配置 E2B 且 `AssetUploadApi` 可用时挂载；离线渲染 Mermaid / draw.io / HTML 并优先复用任务当前活跃沙箱，返回 `ImageDownscaler` 缩放预览图（长边 ≤ 1280px，≤ 150 KB）与永久私有资产 ID（不再作为写文强制前置闸门）。
  - 沙箱工作区（5 个，仅 `sandboxEnabled=true` 挂载）：`read_file`（自动识别图片并缩放为 `ImageBlock`，文本 16 KiB 分页）、`write_file`、`edit_file`、`execute`（保留输出的头 4 KiB 和尾 12 KiB，见[工具与代码如何组合](features/agent-prompts.md#在同一轮任务中使用工具和代码)）、`publish_output`。
  - 联网检索（2 个，仅账号配置 Tavily 挂载）：`web_search`、`web_fetch`（批量最多 3 URL，单份材料返回至多 32 KiB并冻结带 `sourceUrl` 的任务材料；已彻底下线 `tavily_crawl` 与异步 `tavily_research`）。
  - `load_skill`：仅 `snapshot.skills()` 非空时挂载；由 `SkillToolHandler` 一次返回 `SKILL.md` 与附带文件清单，沙箱任务同步经 R2 预签名 URL 拉取校验解压到 `/home/user/workspace/skills/<name>/` 并幂等落库 `agent_tasks.activated_skills`，路径访问兜底防并行竞态。
  - `memory`：仅账号开启个人记忆时准入，通过 `tool_search` 加载，按 `action`（`save`/`correct`/`forget`/`list`/`recall`）统一路由。
  - `mcp_call` 仅在账号存在活跃 MCP 连接或任务授权时挂载，此时 `tool_search` 也提供外部目录。

普通对话按实际操作记录交付。指定[交付清单](../../docs/agent-protocol.md#同一份调研两种不同的要求)时，恢复执行前会核对同任务、同目标的历史证据。只读模式下，混合工具从同一组动作规则生成查询参数和解码器，派发前再校验权限。

### 无状态 `DocumentAuthoringService` 与统一 `ALLOW` + `ToolSuspendException` 审批

Harness v3 彻底废除 `document_candidates` / `document_artifacts` 多步草稿状态机与 `PermissionBehavior.ASK` 双跳恢复，全量工具统一配置 `PermissionBehavior.ALLOW`，需要人工确认时在业务层完成编译校验与不可变提案落库后统一抛出 `ToolSuspendException("awaiting_approval")` 单跳挂起：

- **无状态文档直写与编辑（`DocumentAuthoringService`）**：`write_doc` / `edit_doc` 自动将 `[文字](dontskb-material:<id>)` 替换为已核验材料 `sourceUrl`，引用已发布 `outputs/` 图片零沙箱直读 `WorkspaceOutputStore` 的 `assetId`，保留原生 `diagram` / `htmlEmbed` 节点，经 `CjkEmphasisNormalizer` + CommonMark 编译为 `schemaVersion=4` Tiptap JSON，校验新增 Mermaid（语法错误硬拒绝带行号，E2B 未配/不可用软降级带告警）与 `dontskb-*` 扩展块；`edit_doc` 校验唯一匹配（多处命中零写入返回 `ambiguous_match`）与 `baseRevision` CAS（过期返回 `revision_conflict` + `currentRevision`）。固定工作流 `CaptureArticleWorkflow` 与 `ArticleDiagramWorkflow` 复用同一编译入口。
- **工具入参**  [DocumentOperationSchema](../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/contentedit/DocumentOperationSchema.java) 按操作选择字段。替换时漏传 `newText` 会在预览前失败，删除匹配文字需要显式传 `""`。仅改标题时传 `title` 和 `operations: []`。涉及正文的插入必须指明前后锚点、父容器或文末，避免把拼错的锚点默认为追加。
- **审批模式分流**：账号默认审批模式由 `GET/PUT /api/v1/agent/approval-settings` 管理，单会话可通过 `PUT /api/v1/agent/conversations/{id}/approval-mode` 切换并广播 `approval_mode_changed` SSE，受理时冻结进 `CapabilitySnapshot.approvalMode`：

| 写入或交互类型 | `default` 模式（单跳 `ToolSuspendException`） | `bypass` 免审批模式 |
| --- | --- | --- |
| 文档新建 / 编辑（`write_doc`、`edit_doc`） | 冻结不可变 `document_create` / `document_edit` 提案后抛 `ToolSuspendException` 挂起，等待用户确认 | 单事务调用 `ApprovalService.createAutoApprovedCreate/Edit` 自动落库，标记 `auto_approved=true` 并直接返回 `{status:"applied", documentId, revision, ...}`；仍严格执行 `baseRevision` CAS，冲突零写入 |
| 通用系统可逆写操作（`capture`、`manage_doc`、`workspace` 及 `manage_blog` 撤回/元信息/撤销分享） | 冻结 `system_action` 提案并抛 `ToolSuspendException` 挂起，经 `SystemActionExecutorRegistry` 确认后原子落库 | 单事务调用 `ApprovalService.createAutoApprovedSystemAction` 自动执行落库，标记 `auto_approved=true` 并返回权威 `OperationReceipt` |
| 高敏对外系统操作（`manage_blog` 的 `publish` 与 `share_create`） | 冻结 `system_action` 提案（`riskLevel=high`、`requiresExplicitApproval=true`）并挂起等待确认 | **保持挂起**，`ProposalDecisions.createAutoApprovedSystemAction` 服务端硬校验拒绝自动批准，永不绕过人工确认 |
| 受控 MCP 写操作（`mcp_call(mode="action")`） | 冻结 `mcp_action` 提案并挂起，确认后入队后台执行 | 标记 `auto_approved=true` 并挂起交由任务切换事务自动入队 `agent_external_operations`，由 `ExternalActionWorker` 执行 |
| 向用户提问（`ask_user`）与 MCP 权限申请（`mcp_call(mode="request_access")`） | 抛 `ToolSuspendException` 挂起等待用户回复或授权 | **保持挂起**，永不绕过人工决定 |

改前恢复与回合级沙箱检查点：每次自动或人工确认的文档编辑均记录 `baseRevision` 与新 `revision`，支持通过 `POST /api/v1/documents/{id}/versions/{revision}/restore` 一键恢复。沙箱检查点不再在每次 `write_file`/`edit_file`/`execute` 逐次全量上传，而在 `TaskExecutionMiddleware.onActing` 的沙箱写/执行批次 `doOnComplete` 统一执行 1 次基于内容指纹的增量 Checkpoint 并同步 `outputs/`，任务暂停或结束时由 `SandboxExecution.finish` 收口。

## 上下文与跨任务状态

### 工具输出和摘要

优先在工具返回时限制输出量，减少反复修改已有输入。文本读取默认 16 KiB，材料和网页片段上限为 32 KiB，命令结果保留开头 4 KiB 和结尾 12 KiB。内联图片超过 16 张时会批量缩减至最近 4 张。

- [ContextCompactionMiddleware](../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/context/ContextCompactionMiddleware.java) 在主模型请求前估算输入。超过有效窗口的 80% 时尝试摘要较早轮次，保留完整的工具调用与结果配对。上游在可见输出前报告超窗时最多再做一次应急压缩重试。
- [ConversationCompactionService](../agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationCompactionService.java) 处理手动 `/compact`。会话空闲时生成摘要，提交前再确认历史没有变化。原始消息保留，后续请求从最近锚点加载摘要和较新的对话。

窗口计算、执行项、图片占位和表盘统计见[上下文压缩](../../docs/designs/agent-context-compaction.md)。

### 派生子 Agent

主任务通过 `delegate_tasks` 派发有序 `assignments`（单批最多 `3` 项，单 `goalRevision` 累计最多 `9` 项，修订内 `ordinal` 上限 `24`；唯一索引 `uq_agent_delegated_tasks_active_fp` 仅约束 `running`/`succeeded`，允许失败或取消后重派）。`DelegateTasksTool` 直接通过 AgentScope `2.0.5` 的 `ReActAgent.streamEvents(...)` 驱动内存态子 Agent：

- 子工具目录严格取父任务冻结权限与只读原语集合（`search`、`read_doc`、`read_ref`）的交集，不授予任何写、外网、MCP、沙箱或记忆修改能力。
- 兄弟子任务彼此隔离消息历史，共用父会话模型、并发闸门与执行预算，各工具在返回时限制大小。超过 4,000 字的子任务正文尝试另存全文，父任务收到截断标记和可用的全文引用。
- 实时步骤写入 `agent_delegated_tasks.steps` 并递增单调 `trace_version`；主会话快照/SSE 仅推轻量摘要，客户端按需调 `GET /api/v1/agent/tasks/{id}/delegated/{childId}?afterStep=` 拉取增量轨迹。
- `POST /api/v1/agent/tasks/{id}/delegated/{childId}/cancel` 通过进程内 `ActiveDelegatedRunRegistry` 精准停止指定子任务，不影响父任务与兄弟项；父任务取消或失租时运行中子项转为 `parent_cancelled`。详见 [派生子 Agent 设计](../../docs/designs/agent-subagents.md)。

### 分层记忆、定时任务与分支对话

- **分层记忆**：工作记忆取当前会话冻结窗口；情景记忆基于 PostgreSQL 终态任务与交付检索；待审核、已生效和已撤销的偏好分别对应 `agent_memories.status` 的 `pending`、`active` 和 `revoked`，通过统一 `memory` 工具（`MemoryToolHandler`）操作，每次模型调用按账号与范围临时装入有界偏好，不写框架持久副本。`MemoryReviewWorker` 按静默窗口后台归并并支持用户手工修改保护，详见 [分层记忆设计](../../docs/designs/agent-layered-memory.md)。
- **原会话定时任务**：主 Agent 通过 `manage_schedule` 创建单次或五段 cron 计划（带 IANA 时区），客户端可经会话或账号级接口分页查看与 CAS 修改。`AgentSchedulePoller` 通过数据库锁幂等领取到期项，绑定创建/恢复时的设备会话；到期任务按执行当时的模型、预算与审批模式运行，不继承创建任务的临时收集授权或 MCP 快照，且定时触发的任务禁止再建新计划。
- **分支对话**：`POST /api/v1/agent/conversations/{id}/forks` 按幂等 `operationId` 与消息锚点冻结截至该位置的可见文字到新会话的 `agent_fork_messages`（保留 `message_kind` 以继承压缩分割边界），源会话的提案、收集授权与任务回执不跨越到分支。

## 经审批的外部服务操作

受控远程工具由 `ToolSearch`（`tool_search`）与 `McpCallToolHandler`（`mcp_call`）统一承载，所有远端写入与查询均受服务端业务 ACL 约束（远端 `readOnlyHint` 仅作提示，不授予只读权限）：

1. 任务通过 `tool_search({"query":"list_issues","kind":"read"})` 等调用 查看账号活跃连接并按意图获取已授权只读/写入工具原生参数 Schema；缺少范围时经 `mcp_call(mode="request_access")` 抛 `ToolSuspendException` 挂起等待用户选择连接与业务范围（GitHub 按批准仓库校验，自定义服务器按连接校验）。
2. `mcp_call(mode="action")` 冻结端点、工具契约、完整原生参数及防篡改摘要并抛 `ToolSuspendException` 挂起；`default` 模式需人工确认，`bypass` 模式自动标记并在任务进入 `WAITING_CONFIRMATION` 时同事务入队 `agent_external_operations`。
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

OAuth 使用一次性 `state`（`agent_mcp_connections.oauth_state` 与 `oauth_state_hash`）、PKCE S256 与短时回调，支持供应商签发的 refresh token，详见 [连接与授权设计](../../docs/designs/agent-mcp-connections.md)。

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

### 按问题找持久化记录

数据库从 [V1 基线](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)开始，之后依次应用[增量迁移](../backend-app/src/main/resources/db/migration/)。例如替换消息用到的 `superseded_by_task_id` 来自 V4。下面列出排查时常用的表，完整字段以迁移和 [Mapper](../agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/) 为准。

| 问题 | 主要记录 |
| --- | --- |
| 发送后看不到这轮对话 | `agent_conversations`、`agent_conversation_messages`、`agent_tasks`、`agent_idempotency_operations` |
| 收不到进度，或恢复后出现重复内容 | `agent_events`、`agent_stream_messages`、`agent_execution_items`、`agent_execution_results`、`agent_scope_session_state` |
| 工具、模型调用和子任务用了多少预算 | `agent_model_calls`、`agent_tool_calls`、`agent_delegated_tasks`，结合任务的 `budget_epoch` 查看 |
| 正在等谁审批，写入有没有完成 | `agent_proposals`、`agent_external_operations`、`agent_task_deliveries` |
| 回答用了哪些材料 | `agent_task_materials`、`agent_task_material_reads`、`agent_conversation_document_reads`、`agent_conversation_references` |
| 本次使用了哪版配置 | `agent_account_settings`、`agent_model_profiles`、`agent_model_profile_versions`、`agent_model_providers`、`agent_model_provider_versions`、`agent_tool_service_versions` |
| 任务能使用哪些外部服务 | `agent_mcp_connections`、`agent_mcp_business_grants`、`agent_task_mcp_business_access` |
| 文件从哪里来，旧版是否还在 | `agent_sandbox_runs`、`agent_workspace_checkpoints`、`agent_workspace_outputs`、`agent_workspace_output_versions`、`agent_skills` |
| 为什么跨会话想起某条信息 | `agent_memories`、`agent_memory_reviews`、`agent_memory_embeddings`、`agent_episode_embeddings` |
| 对话接续的起点在哪里 | `agent_fork_messages`、`agent_conversation_compactions`、`agent_schedules` 及其触发的普通任务 |

## 验证入口

从 `backend/` 目录执行。完整验收的构建前提、场景清单与隔离要求见[测试与可测性](testing.md)。

```bash
./mvnw -pl agent -am test
python3 scripts/test_agent.py --client-root "$(cd .. && pwd)" --scenario delivery
```

所有数据库验收均创建本次专用 PostgreSQL / Redis / S3 并显式注入 `TEST_DATABASE_URL`，不读取日常 `.env` 或生产凭据。
