# 修改最近一次消息（回填主输入框 + 统一消息入口替换重跑）设计文档

- 日期：2026-12-08（2026-12-09 按 Codex CLI 回填主输入框模式收口）
- 状态：已选定方向（方案 1：回填主输入框 + 复用唯一 `POST /messages`）
- 关联文档：[个人 Agent 运行与跨端协议](../../agent-runtime.md)、[Agent 工作区](../../agent-frontend.md)、[后端开发边界](../../../backend/AGENTS.md)

---

## 1. 背景与意图（Why）

目前 DontsKb 的个人 Agent 仅支持修改**尚未启动的排队任务（`queued`）**（`PATCH /api/v1/agent/tasks/{id}`），以及从任意历史消息**另开新会话分支**（`POST /api/v1/agent/conversations/{id}/forks`）。

高频使用痛点是：刚发完一条消息并得到回答（或任务受阻、取消、停在确认提问上）后，想修改最近一条提问并重新生成回答，同时不想在侧边栏多建一条分支会话，也不想让跑偏的那轮对话留在上下文里。

参考 **Codex CLI（`openai/codex`）** 的 `Esc Esc` 回退回填交互并结合 DontsKb「所有消息走唯一入口 `POST /api/v1/agent/conversations/{id}/messages`」的架构原则，本设计采用**「点编辑 → 回填主输入框（不提前破坏原回答）→ 点发送复用唯一 `POST /messages` 原子替换最近一轮并重跑」**：用户既能改文字，又能顺手增删 `@` 引用、调整附件/技能或切换模型与思考强度；随时可点取消且原回答毫发无损。

---

## 2. 目标、非目标与反目标

### 目标（Goals）
1. **顺手、无损取消的主输入框编辑体验**：在 Web 与 Flutter 端，对当前会话**最近一条符合条件的用户消息**提供「编辑」入口；点击后将原消息正文及可恢复的 `@` 引用/目标上下文回填到底部主输入框，并在输入框上方展示「正在修改上一条消息 · 取消」轻条。用户可自由修改正文、增删引用/附件/技能或切换模型/思考强度；点取消则恢复原草稿、原回答毫发无损。
2. **严格遵守单一消息入口**：不另造独立重跑端点，直接复用现有幂等入口 `POST /api/v1/agent/conversations/{id}/messages`（新增可选字段 `replaceTaskId` + `replaceTaskRevision`），100% 复用既有消息指纹幂等、引用归属核验、材料冻结、上传文件校验与任务入队流水线。
3. **上下文与缓存干净**：提交替换后，被替换的旧一轮彻底退出后续模型上下文、工作集短句柄、上下文占用统计、手动压缩切片、分支复制、后台记忆回顾、情景/向量记忆检索与暖沙箱热交接；修改点之前的 Append-Only 前缀保持字节级不变，继续命中 Prompt Cache。
4. **无损审计与安全护栏**：数据库不物理删除旧任务与旧消息，保留完整审计记录与已生效回执；存在未决或结果不明的外部写入时禁止替换；已落库的知识库/记忆/定时任务变更绝不静默回滚，而在编辑提示条里给出清晰说明。
5. **跨端实时一致与幂等**：复用现有 `operationId` + `requestFingerprint` 幂等重放、OpenAPI 生成流程与 SSE（`schemaVersion: 2`）增量同步，多标签页与跨端（Web / macOS / Android）实时一致。

### 非目标（Non-Goals）
- 不实现 ChatGPT / Claude / Pi 风格的**同会话树形多版本切换（`< 1/2 >` / `parentId + leafId`）**。
- 不支持编辑**历史中间**的早期用户消息（仅限最近一轮；更早位置继续由「从这里另开对话」承接）。
- 不自动撤销上一轮已经实际应用到知识库、记忆或定时任务的写操作（与 Codex CLI 一致：只回退对话上下文，不回滚已落库副作用）。

### 反目标（Anti-Goals）
- **绝不另写第二套任务入队/引用冻结逻辑**：所有输入核验、附件绑定与入队严格复用 `ConversationMessageService` 既有链路。
- **绝不污染后续模型上下文**：新任务不能看到被替换旧任务的目标、回答、失败原因、死提案、工作区产物或旧暖沙箱临时文件。
- **绝不制造并发写竞争**：不允许在旧任务仍有活跃后台 Worker 租约（`running` / `stopping`）时替换重跑。

---

## 3. 架构约束与前提

1. **数据库约束（遵守 V3 去业务逻辑化基线）**：
   - 在已应用 `V1`–`V3` 基础上仅新增增量迁移（`V4__agent_task_superseded_by.sql`）。
   - PostgreSQL 只建列和索引，**禁止新增外键、CHECK 约束、触发器、存储过程或视图**；所有状态校验与一致性由 Java `@Transactional` 仓储层在会话行锁下维护。
2. **公开契约单一事实源**：
   - 变更同步写入 `backend/backend-app/src/main/resources/static/openapi.yaml`，经 `corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"` 重新生成镜像与 TypeScript 类型，不手改生成文件。
3. **源码规模与代码组织**：
   - 后端、Web、Flutter 单生产源文件均严格控制在 600 行以内，超限时按单一职责拆分。

---

## 4. 方案对比与决策（Approaches）

| 方案 | 做法摘要 | 取舍与结论 |
| --- | --- | --- |
| **方案 1：回填主输入框 + 复用唯一 `POST /messages`（已选定）** | 点编辑把原文和上下文回填主输入框（可取消、可顺手改引用/附件/模型），发送时走现有 `POST /conversations/{id}/messages` 附带 `replaceTaskId` + `replaceTaskRevision`，单事务软标记旧任务 `superseded_by_task_id` 并入队新任务。 | 契合 DontsKb 唯一消息入口原则、不重复造轮子、支持取消且能顺手换模型/改引用，代码最薄、幂等与离线重试天然复用。**用户已确认选定。** |
| **方案 2：独立 `POST /tasks/{id}/rollback` + 回填主输入框（原汁 Codex CLI）** | 先调回退接口撤掉最后一轮对话上下文，再把原文放回输入框普通发送。 | 后端极简，但点编辑瞬间旧回答即从屏幕消失，若用户反悔取消无法复原旧回答。放弃。 |
| **方案 3：独立 `POST /tasks/{id}/edit-rerun` 后台继承重跑** | 行内只改正文，后端反查旧任务的引用/附件/技能/`documentDraft` 并重跑。 | 复制了半套 `ConversationMessageService` 且引入脆弱的 `documentDraft` 降级逻辑，也无法在编辑时换模型或调附件。放弃。 |
| **方案 4：树形多版本会话（Pi `/tree` 或 ChatGPT `< 1/2 >`）** | 引入 `parent_id` + 活跃叶指针改造为会话树。 | 与 DontsKb 线性任务/压缩锚点/定时任务/工作集架构冲突大，工程量高一个数量级，且与「从这里另开对话」重叠。放弃。 |

---

## 5. 详细设计

### 5.1 适用范围与准入条件（Eligibility Rules）

本能力与现有排队编辑互补：
- **`queued`（未启动的排队任务）**：继续沿用现有 `PATCH /api/v1/agent/tasks/{id}` 原地改目标，行为不变。
- **已启动过或已结束的最近一轮**：通过 `POST /api/v1/agent/conversations/{id}/messages` 携带 `replaceTaskId` + `replaceTaskRevision` 替换重跑，必须**同时满足**以下条件（后端强校验，前端同步据此控制「编辑」按钮显隐）：

| 检查项 | 规则 | 不满足时后端响应 |
| --- | --- | --- |
| 成对传参 | `replaceTaskId` 与 `replaceTaskRevision` 必须同时为空或同时有效（`replaceTaskId` 为合法 UUID，`replaceTaskRevision >= 1`）；携带替换参数时 `action` 仅允许 `auto` 或 `new_task`（不能与 `steer` / `resume` / `status_query` / `workflow` 混用） | `400 invalid_input` |
| 归属与状态 | `replaceTaskId` 属于当前账号和当前会话，`superseded_by_task_id IS NULL`、`queue_disposition IS NULL`、`trigger_message_id IS NOT NULL`、`schedule_id IS NULL`、`workflow_input IS NULL`、`goal_revision == replaceTaskRevision` | `404` / `409 operation_conflict` |
| 任务生命周期 | 必须处于 `completed`、`blocked`、`cancelled` 或 `waiting_confirmation` 之一；`queued` 走既有排队编辑，`running` / `stopping` 须先停止再编辑 | `409 operation_conflict` |
| 外部写入安全 | 不存在 `executing` 或 `unknown` 状态的外部操作提案，也不存在 `status = 'unknown'` 的交付项 | `409 operation_conflict` |
| 严格最近一轮 | 会话中不存在任何其他非替换活跃/排队任务（`queued` / `running` / `stopping`，以及除本任务外的 `waiting_confirmation`）；不存在晚于本任务的未替换可见任务；不存在锚点落在本任务及之后的会话压缩记录（`latestCompaction`）；不存在晚于本任务的独立可见消息（例如后续 `status_query` 或压缩分割条） | `409 operation_conflict` |
| 会话并发与容量 | 沿用 `POST /messages` 的 `expectedSelectionRevision`、`expectedApprovalMode` 与正文校验；未替换任务数上限保持 100（替换净增 0），另设单会话总任务行硬上限 300 防止刷表 | `409 operation_conflict` / `400 invalid_input` |

> **说明**：分支继承消息（`kind = 'fork_history'`）无关联任务，不属于可编辑范围。

---

### 5.2 数据库增量迁移（Flyway `V4`）

新增 `backend/backend-app/src/main/resources/db/migration/V4__agent_task_superseded_by.sql`：

```sql
ALTER TABLE public.agent_tasks
    ADD COLUMN superseded_by_task_id character varying(36);

CREATE UNIQUE INDEX idx_agent_tasks_superseded_by_task_id
    ON public.agent_tasks (superseded_by_task_id)
    WHERE superseded_by_task_id IS NOT NULL;

CREATE INDEX idx_agent_tasks_conversation_active_lineage
    ON public.agent_tasks (conversation_id, created_at, id)
    WHERE superseded_by_task_id IS NULL;

ALTER TABLE public.agent_conversations
    ADD COLUMN auto_titled_task_id character varying(36);
```

设计要点：
- **不复写 `queue_disposition`**：`queue_disposition` 仅为 `varchar(8)`（`removed` / `applied`），语义专指未执行排队项；独立列 `superseded_by_task_id` 语义清晰且天然形成「旧任务 → 新任务」1:1 唯一审计链（部分唯一索引保证一个新任务至多替换一个旧任务，且重放时可直接反查 `supersededTaskId`）。
- **`auto_titled_task_id`**：替代「从未发出过 `title_changed` 事件」作为 AI 自动命名并发守卫，使首轮编辑既能立即更新占位标题，又能在新一轮完成后重新触发一次 AI 精准命名。
- **零外键、零 CHECK 约束**：严格遵守 `V3` 数据库去业务逻辑化规范。

---

### 5.3 统一消息协议、幂等与事务提交

#### 公开接口扩展（复用现有端点）
**`POST /api/v1/agent/conversations/{id}/messages`**

请求体 `PostMessageRequest` 新增 2 个可选字段：
```json
{
  "operationId": "uuid",
  "content": "修改后的正文",
  "replaceTaskId": "old-task-uuid",
  "replaceTaskRevision": 1,
  "contextRefs": [...],
  "executionInputs": {...},
  "skillIds": [...],
  "expectedSelectionRevision": 3,
  "expectedApprovalMode": "default"
}
```

响应体 `MessageAcceptedView`（OpenAPI `AgentMessageAccepted`）扩展向后兼容字段：
- `resolution`：新增 `"task_replaced"`（枚举 `PostMessageResolution.TASK_REPLACED`）
- `supersededTaskId`：`string | null`（替换路径返回 `oldTaskId`，普通发送为 `null`）
- 其余字段不变：`userMessage`、`assistantMessage`（`null`）、`task`（新入队任务）、`sequence`。

`TaskView`（OpenAPI `AgentTask`）新增只读可选字段：
- `supersededByTaskId`：`string | null`（被替换的旧任务指向新任务 ID，正常任务为 `null`）。

#### 幂等重放（零额外幂等表）
- `ConversationMessageRequest.fingerprint()` 纳入 `replaceTaskId` 与 `replaceTaskRevision`。
- 重复提交相同 `operationId` 与一致请求时，直接命中现有 `conversations.findMessageByOperationWithFingerprint(...)`；`replayAccepted` 根据 `task.id()` 通过 `idx_agent_tasks_superseded_by_task_id` 反查 `supersededTaskId`：若非空，返回 `resolution = "task_replaced"` 与 `supersededTaskId`，无需额外幂等表或特殊状态恢复代码。

#### 路由与单事务提交流程
1. **事务外路由与准备**：
   - `ConversationMessageRouter` 见 `req.replaceTaskId() != null` 时，直接分派 `Plan.NewTask`（跳过 `status_query` / `steer` / `resume` 意图猜测，确保“修改上一条消息”一定创建替换新轮次）。
   - 正常执行既有 `verifyInputs`（校验客户端当前附带的 `contextRefs` / `targetRef` / `executionInputs`）与 `prepareNewTaskInputs`。
2. **单事务原子提交（`conversations.lockForMessage`）**：
   - 既有幂等二次检查。
   - 若 `req.replaceTaskId() != null`，委托 `TaskReplaceCoordinator`（独立小协作者，避免撑大 `ConversationMessageService`）校验第 5.1 节全部准入条件：
     - 若旧任务处于 `waiting_confirmation`：作废挂起提案（`approvals.invalidate(oldTaskId, "cancelled")`）、闭合未闭合流消息、并将旧任务状态迁为 `cancelled`（递增 `fence` 防迟到回写）。
   - 执行既有 `enqueue(...)` 原子写入新用户消息（追加 `MESSAGE` SSE）并入队新任务（冻结当前会话模型、思考强度、审批模式与能力快照；追加 `TASK` SSE）。
   - 条件更新旧任务：`UPDATE agent_tasks SET superseded_by_task_id = #{newTaskId}, updated_at = clock_timestamp() WHERE id = #{oldTaskId} AND owner_id = #{ownerId} AND superseded_by_task_id IS NULL`（影响行数必须为 1）。
   - 清理旧任务残留后台项：
     - 删除 `agent_memory_reviews` 中归属旧任务关联消息（`trigger_message_id` 及 `linked_task_id = oldTaskId`）且 `finished_at IS NULL` 的待回顾项；
     - 删除 `agent_episode_embeddings` 中 `owner_id = #{ownerId} AND task_id = #{oldTaskId}` 的旧情景向量，保证 HNSW 检索零脏命中。
   - **首轮自动标题协同**：若会话 `NOT title_manually_set`、`fork_origin IS NULL` 且旧任务之前无其他未替换任务，使用 `ConversationTitleFormatter` 按新正文刷新占位标题、将 `auto_titled_task_id` 置空，并追加 `TITLE_CHANGED` SSE 事件。`ConversationTitleGenerator` / `MybatisConversationAutoTitleStore` 改为以 `NOT title_manually_set AND fork_origin IS NULL AND auto_titled_task_id IS NULL` + `非替换已完成任务数 <= 1` 作为并发守卫，AI 自动命名写回时原子记录 `auto_titled_task_id = taskId`。
   - **SSE 事件顺序（完全兼容既有 `schemaVersion: 2`，无新增事件类型）**：
     - 对旧任务追加 `TASK` 事件（携带 `supersededByTaskId = newTaskId`，若原为 `waiting_confirmation` 则 `status = 'cancelled'`）；
     - 新用户消息 `MESSAGE` 事件与新任务 `TASK` 事件（附带按过滤后基线重算的 `contextUsage`）。
   - 提交后唤醒 `TaskQueueSignal`。

---

### 5.4 全链路排除已替换任务清单（后端）

以下全部读路径统一过滤 `superseded_by_task_id IS NULL`：

1. **会话快照（`MybatisConversationStore.snapshot`）**：
   - `TaskMapper.tasks` 过滤 `t.superseded_by_task_id IS NULL`；
   - `ConversationMapper.listMessages` 排除 `id = st.trigger_message_id` 或 `linked_task_id = st.id`（`st` 为同会话 `superseded_by_task_id IS NOT NULL` 任务，含曾附加在旧任务上的 `steer` / `resume` 消息）；
   - 快照 `memoryUpdates` 过滤掉 `taskId` 指向已替换任务的条目，防止前端误挂到新任务上。
2. **模型历史窗口（`ConversationHistory` & `TaskLeaseCoordinator.freezeContextOnClaim`）**：
   - `ConversationHistory.terminalTasks` 过滤 `task.supersededByTaskId() == null && task.queueDisposition() == null`；
   - `freezeContextOnClaim` 仅载入未替换的先序任务。
3. **可见工作集与引用索引（`ConversationWorkingSet` & `ConversationWorkingSetMapper` & `ConversationMapper.listReferences`）**：
   - `products`、`materials`、`reads`（`agent_conversation_document_reads` JOIN `agent_tasks`）、`outputs`（`agent_workspace_outputs` JOIN `agent_tasks`）与 `agent_conversation_references` 统一排除 `source_task_id` / `task_id` 指向已替换任务的条目。
4. **上下文占用计算（`ConversationContextUsageCalculator` & `TaskMapper.findContextUsageTasks`）**：
   - 过滤 `superseded_by_task_id IS NULL`，编辑后表盘立即回落到修改前基线再叠加新轮次。
5. **从消息另开对话（`ConversationForkStatements.copyVisible` & `anchorSequence`）**：
   - 过滤 `t.superseded_by_task_id IS NULL` 与 `latest` 状态 `supersededByTaskId IS NULL`，并在 `visible` 独立消息分支显式排除归属已替换任务的 `trigger_message_id` / `linked_task_id` 消息。
6. **记忆与向量检索（`MemoryReviewMapper`、`EpisodeMemoryMapper`、`MemoryEmbeddingMapper`）**：
   - 全部增加 `AND t.superseded_by_task_id IS NULL`；替换事务内同步删除旧任务在 `agent_episode_embeddings` 中的旧向量行，确保 `HybridMemorySearchMapper` 零脏命中。
7. **暖沙箱隔离（`SandboxIdleHandoff`）**：
   - `canReuseIdle` 禁止复用 `store.isTaskSuperseded(idle.ownerId(), idle.taskId())` 为真的空闲暖沙箱，触发驱逐关闭，避免旧轮次未发布临时文件污染新轮次。
8. **会话目录与自动标题（`ConversationMapper`）**：
   - `conversations()` 的 `attention` 聚合与 `isEligibleForAutoTitle` 均过滤 `t.superseded_by_task_id IS NULL`，并按 `auto_titled_task_id IS NULL` 守卫。
9. **任务数配额（`TaskMapper.taskCount`）**：
   - 100 轮常规上限统计 `superseded_by_task_id IS NULL`；另增 `totalTaskCount` 校验硬上限 300。

---

### 5.5 客户端交互与状态同步（Web + Flutter）

#### 入口与显隐
- Web 与 Flutter 共用同一套判定逻辑 `canEditLatestTask(snapshot, task, hasPendingLocal)`：
  - 仅对**时间线最后一条可见任务**生效；
  - 非定时、非工作流、有触发用户消息、`queueDisposition == null`、`supersededByTaskId == null`；
  - 状态为 `completed` / `blocked` / `cancelled` / `waiting_confirmation`；
  - 无其他活跃/排队任务、无本地未确认发送草稿、无 `executing`/`unknown` 提案或 `unknown` 交付、且该任务之后无压缩分割条或独立消息。
- 按钮位置：
  - **Web**：在最近一条用户消息下方的 `MessageActions` 中，于「复制消息」左侧展示静谧的「编辑」按钮（样式与既有 `queued` 编辑按钮一致）。
  - **Flutter**：在最近一条用户消息操作区提供「编辑」入口，与「复制」「从这里另开对话」并列。

#### 回填主输入框交互（Codex 风格 + 无损取消）
- 点击「编辑」后：
  1. **备份当前未发送草稿**（在内存态保存编辑前的输入框草稿，点「取消」时无损恢复）。
  2. **回填主输入框**：
     - 正文：未 `steer` 时回填 `triggerMessage.content`；若该任务曾被补充引导（`goalRevision > 1`），回填完整有效 `task.goal`。
     - 上下文引用：从 `triggerMessage.sentReferences` 中自动还原可编辑的文章/收集卡片 `@` 上下文芯片（若旧任务原本携带 `sourceRef` 产物引用也按现有上下文芯片还原；用户可随时点击 `×` 移除或继续 `@` 添加）。
     - 附带替换上下文：`replaceTask = { id: task.id, goalRevision: task.goalRevision, hasSideEffects }`，并自动聚焦主输入框将光标移至末尾。
  3. **输入框上方编辑状态条**（复用 Web `ComposerContextChips` / Flutter 输入区顶部上下文条）：
     - 主行：`正在修改上一条消息` + `[取消]` 按钮（不改变原有消息和回答的显示）。
     - 若旧任务存在已生效副作用（任一 `proposal.status === 'applied'`、`createdSchedules > 0` 或存在该任务的 `memoryUpdates`），下方展示一行静谧轻提示：
       > 上一轮已保存的文档、记忆或定时任务不会自动撤销，发送后将基于当前最新状态重新生成。
  4. **自由调整与发送**：
     - 用户可在主输入框里改正文、增删 `@` 引用、上传附件、选 `/` 技能、切模型、调思考强度或切换审批模式（**不禁止正文未改动时重发**，方便换模型或加附件后直接重跑）。
     - 点击发送时走完全正常的 `send` / outbox 提交流程，在 `POST /conversations/{id}/messages` 请求体中自动带上 `replaceTaskId` 与 `replaceTaskRevision`，完整复用本地 `operationId` 幂等重发、模型/审批冲突提示（`409`）与发送失败重试恢复。
     - 若期间快照变化导致 `replaceTask` 失效（例如另一端已发了新消息或触发了定时任务），自动清除编辑态或发送返回 `409` 时保留用户输入并提示「上一条消息状态已变化，请确认后重发」。

#### 前端状态合并（HTTP + SSE 双重一致）
- **SSE 路径**：当 Web `applyTaskEvent` 或 Flutter `AgentController` 收到 `kind === 'task'` 且 `payload.task.supersededByTaskId` 非空时，立即更新本地 `tasks` 中该旧任务。
- **时间线与附属视图过滤**：
  - Web（`use-conversation-timeline.ts`、`conversation-compaction-popover.tsx`、`overview-summary.ts`、`task-stream-reconcile.ts`、`use-conversation-viewport.ts`、`conversation-timeline-list.tsx`）与 Flutter（`agent_transcript.dart`、`agent_overview_summary.dart`）统一排除 `task.supersededByTaskId != null` 的任务、其 `triggerMessageId` 与 `linkedTaskId` 关联消息、以及归属已替换任务的 `memoryUpdates`。
- **HTTP 立即回写**：`POST /messages` 返回 `resolution === 'task_replaced'` 及 `supersededTaskId` 时，本地 `mergeMessageReceipt` 立即把旧任务标上 `supersededByTaskId = receipt.task.id` 并合并新 `userMessage` 与新 `task`，与随后到达的 SSE 按 `sequence` 无缝去重，零闪烁过渡到新回答流式输出。
- **深链容错**：若 `?task=<id>` 指向已替换任务，不报错，自然落回会话底部。

---

## 6. 留给实现阶段决定的细节（Left to Builder）

- Java 侧具体协作者拆分（例如独立 `TaskReplaceCoordinator` 处理替换校验、旧任务取消/软标记、清理与标题重置，保持每个生产源文件 ≤ 600 行）。
- OpenAPI schema 组件命名及 `@dontskb/api-client` 重新生成差异核对。
- Web 与 Flutter 编辑态草稿备份/取消恢复的具体状态钩子实现。
- 单元测试、PostgreSQL 集成测试、Playwright E2E 与 Flutter Widget 测试的具体用例组织。
