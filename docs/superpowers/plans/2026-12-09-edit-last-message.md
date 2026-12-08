# 修改最近一次消息（回填主输入框 + 统一消息入口替换重跑）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 DontsKb 个人 Agent 实现 Codex 风格的「修改最近一次消息」能力：在 Web 与 Flutter 端点击最近一条符合条件的用户消息「编辑」，回填到底部主输入框（可取消、可顺手改引用/附件/模型），发送时复用唯一入口 `POST /api/v1/agent/conversations/{id}/messages` 原地替换最近一轮并基于修改前上下文重跑。

**Architecture:** 通过 Flyway 增量迁移 `V4` 在 `agent_tasks` 新增 `superseded_by_task_id`、在 `agent_conversations` 新增 `auto_titled_task_id`（零外键、零 CHECK 约束）。扩展既有 `POST /api/v1/agent/conversations/{id}/messages` 增加可选 `replaceTaskId` 与 `replaceTaskRevision`，100% 复用 `ConversationMessageService` 的输入校验、材料冻结、幂等指纹与任务入队流水线，由轻量协作者 `TaskReplaceCoordinator` 在同一会话行锁事务内完成准入校验、`waiting_confirmation` 提案作废、旧任务软标记、未完成记忆回顾与旧情景向量清理、首轮占位标题重置及 `schemaVersion: 2` SSE 推送；全链路读路径与 Web/Flutter 客户端统一过滤 `supersededByTaskId != null`。

**Tech Stack:** Java 25 / Spring MVC / MyBatis / PostgreSQL (Flyway) / OpenAPI 3.1 / TypeScript / React / TanStack Query / Vitest / Playwright / Flutter (Dart).

**Spec:** [docs/superpowers/specs/2026-12-08-edit-last-message-design.md](../specs/2026-12-08-edit-last-message-design.md)

## Global Constraints

- 遵守 V3 数据库去业务逻辑化基线：仅新增 Flyway 增量迁移 `V4__agent_task_superseded_by.sql`，PostgreSQL 禁止新增外键、CHECK 约束、触发器、存储过程或视图。
- 严格遵守单一消息入口原则：不新增独立 `edit-rerun` HTTP 端点，全部消息发送与替换重跑统一走 `POST /api/v1/agent/conversations/{id}/messages`。
- 单生产源文件上限 600 行（后端 Checkstyle `FileLength`，Web/Flutter `corepack pnpm check:file-length`）。
- 公开 HTTP 契约以 `backend/backend-app/src/main/resources/static/openapi.yaml` 为唯一事实源，变更后运行 `corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"`，禁止手改生成文件。
- 不改变 `queued` 任务的既有 `PATCH /api/v1/agent/tasks/{id}` 编辑行为；`running` / `stopping` 任务须先停止再编辑。
- 不物理删除旧任务、旧消息、已生效提案或工作区记录；已落库知识库/记忆/定时任务变更不自动撤销，仅在编辑提示条里说明。
- 使用仓库固定工具链：`./mvnw`（Java 25）、`corepack pnpm`（Node >= 22.22）、`flutter`；未获明确提交授权前不执行 `git commit`。

## Review Focus

1. **编辑处于 `waiting_confirmation` 的任务（含挂起 `ask_user` / 写入提案）**：提交替换后必须在同一事务内作废挂起提案、闭合旧流并递增 `fence`，避免另一标签页点击旧确认按钮写入已替换轮次（由 Task 3 集成测试验证）。
2. **网络超时后使用相同 `operationId` 幂等重试**：复用到 `ConversationMessageService` 的 `findMessageByOperationWithFingerprint` 重放时，必须经 `idx_agent_tasks_superseded_by_task_id` 反查并原样返回 `resolution = "task_replaced"` 与 `supersededTaskId`，不得误报 `409` 或重复建任务（由 Task 3 单元测试与集成测试验证）。
3. **带替换参数时的意图路由防劫持**：用户把上一条消息改成类似「进度怎么样了」或「继续刚才的」文本时，只要携带 `replaceTaskId`，`ConversationMessageRouter` 必须强制路由为 `Plan.NewTask` 而非误判为 `status_query` / `resume` / `steer`（由 Task 3 单元测试验证）。
4. **多端 SSE 实时替换与 `memoryUpdates` 归属隔离**：另一端通过 SSE 收到旧任务 `supersededByTaskId` 更新时，必须立刻隐藏旧任务、旧触发消息、关联 `steer` 消息与归属旧任务的 `memoryUpdates`，绝不能把旧记忆胶囊误挂到新任务上（由 Task 2/3 快照测试 + Task 4 Web 测试 + Task 5 Flutter 测试验证）。
5. **编辑取消无损恢复与首轮标题联动**：点「编辑」后点「取消」必须恢复编辑前主输入框草稿且原回答零变化；编辑未手动改名的首轮后即时刷新占位标题并允许新一轮再次 AI 自动命名，手动改名过的会话标题不受影响（由 Task 3 集成测试 + Task 4/5 客户端测试验证）。

---

### Task 1: Flyway `V4` 增量迁移、核心 DTO 与领域规则扩展

**Files:**
- Create: `backend/backend-app/src/main/resources/db/migration/V4__agent_task_superseded_by.sql`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/domain/task/model/AgentTask.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/task/dto/TaskView.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskRow.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskContextRow.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/conversation/dto/PostMessageResolution.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/conversation/dto/MessageAcceptedView.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationHistory.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationContextUsageCalculator.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/domain/task/model/AgentTaskTest.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/application/conversation/ConversationHistoryTest.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/application/conversation/ConversationContextUsageCalculatorTest.java`

**Interfaces:**
- Produces:
  - Flyway `V4__agent_task_superseded_by.sql`: `agent_tasks.superseded_by_task_id varchar(36)` + `idx_agent_tasks_superseded_by_task_id` + `idx_agent_tasks_conversation_active_lineage`, `agent_conversations.auto_titled_task_id varchar(36)`
  - `AgentTask.supersededByTaskId()` (String, nullable) 与 `AgentTask.prepareReplace(long expectedRevision)` -> `TaskTransition`（校验状态属于 `{COMPLETED, BLOCKED, CANCELLED, WAITING_CONFIRMATION}`、`expectedRevision`、`!workflowBacked`、`!hasInFlightExternalAction`、`!hasUnknownDelivery`、`supersededByTaskId == null`、`triggerMessageId != null`；`WAITING_CONFIRMATION` 时返回取消迁移并递增 `fence`、作废挂起提案、闭合活跃流；终态返回无状态变更迁移）
  - `TaskView.supersededByTaskId()` (String, nullable)
  - `PostMessageResolution.TASK_REPLACED("task_replaced", "已替换任务")`
  - `MessageAcceptedView(String resolution, ConversationMessageView userMessage, ConversationMessageView assistantMessage, TaskView task, String supersededTaskId, long sequence)` + 5 参委托构造（`supersededTaskId = null`）

- [ ] **Step 1: 编写失败的领域、历史窗口与上下文占用单元测试**
  - `AgentTaskTest`：验证 `prepareReplace` 允许 `completed` / `blocked` / `cancelled` / `waiting_confirmation`（并对 `waiting_confirmation` 生成取消 + 提案作废 + 流闭合迁移），拒绝 `queued` / `running` / `stopping` / `workflowBacked` / `hasInFlightExternalAction` / `hasUnknownDelivery` / `supersededByTaskId != null` / `triggerMessageId == null` / 修订不匹配。
  - `ConversationHistoryTest`：验证 `freeze` 与 `collectForCompaction` 排除 `supersededByTaskId != null` 与 `queueDisposition != null` 任务。
  - `ConversationContextUsageCalculatorTest`：验证 `calculate` 排除 `supersededByTaskId != null` 任务。

- [ ] **Step 2: 运行单元测试确认失败**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=AgentTaskTest,ConversationHistoryTest,ConversationContextUsageCalculatorTest`
  - Expected: FAIL

- [ ] **Step 3: 新增 Flyway `V4` 迁移并实现核心 DTO 与领域规则**
  - 按 Spec §5.2 创建 `V4__agent_task_superseded_by.sql`（无外键/CHECK）。
  - 实现 `AgentTask.prepareReplace`、`TaskView`/`TaskRow`/`TaskContextRow`/`TaskMapper` 字段透传、`PostMessageResolution.TASK_REPLACED`、`MessageAcceptedView.supersededTaskId`，并在 `ConversationHistory.terminalTasks` 与 `ConversationContextUsageCalculator` 中过滤 `supersededByTaskId == null && queueDisposition == null`。

- [ ] **Step 4: 重跑单元测试验证通过**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=AgentTaskTest,ConversationHistoryTest,ConversationContextUsageCalculatorTest`
  - Expected: PASS

---

### Task 2: 全链路持久化过滤、首轮自动命名守卫与暖沙箱隔离

**Files:**
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/conversation/ConversationMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/conversation/MybatisConversationStore.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/conversation/ConversationForkStatements.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/conversation/MybatisConversationAutoTitleStore.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/conversation/port/ConversationAutoTitleStore.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/conversation/ConversationTitleGenerator.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/ConversationWorkingSetMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/memory/MemoryReviewMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/memory/EpisodeMemoryMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/embedding/MemoryEmbeddingMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/sandbox/SandboxIdleHandoff.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/sandbox/port/SandboxStore.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/sandbox/MybatisSandboxStore.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/sandbox/SandboxMapper.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/infrastructure/engine/conversation/ConversationTitleGeneratorTest.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/application/sandbox/SandboxIdleHandoffTest.java` (或现有沙箱热交接测试)

**Interfaces:**
- Consumes: Task 1 的 `V4` 列及 `TaskView.supersededByTaskId()`。
- Produces:
  - `TaskMapper.markSuperseded(String owner, String taskId, String replacementTaskId)` -> `int`
  - `TaskMapper.findSupersededTaskId(String owner, String replacementTaskId)` -> `String`（经唯一索引反查，供幂等重放复用）
  - `TaskMapper.totalTaskCount(String ownerId, String conversation)` -> `int`（`taskCount` 统计 `superseded_by_task_id IS NULL`）
  - `TaskMapper.hasNewerVisibleTask(String ownerId, String conversationId, String taskId)` -> `boolean`
  - `TaskMapper.hasEarlierVisibleTask(String ownerId, String conversationId, String taskId)` -> `boolean`
  - `TaskMapper.hasActiveOrQueuedOtherTask(String ownerId, String conversationId, String excludeTaskId)` -> `boolean`
  - `ConversationMapper.hasStandaloneMessageAfterTask(String ownerId, String conversationId, String taskId)` -> `boolean`
  - `ConversationMapper.resetPlaceholderTitle(String ownerId, String conversationId, String title)` -> `int`（更新占位标题并置空 `auto_titled_task_id = NULL`）
  - `ConversationAutoTitleStore.applyAutoTitle(String ownerId, String conversationId, String taskId, String title)` -> `boolean`（原子记录 `auto_titled_task_id = #{taskId}` 并推送 `TITLE_CHANGED`）
  - `MemoryReviewMapper.deletePendingForTask(String owner, String taskId)` -> `int`
  - `MemoryEmbeddingMapper.deleteEpisodeEmbedding(String ownerId, String taskId)` -> `int`
  - `SandboxStore.isTaskSuperseded(String ownerId, String taskId)` -> `boolean`

- [ ] **Step 1: 编写失败的自动命名与暖沙箱隔离单元测试**
  - 验证 `ConversationTitleGenerator` 将已完成任务 ID 透传给 `applyAutoTitle(ownerId, conversationId, taskId, title)`。
  - 验证 `SandboxIdleHandoff.canReuseIdle` 在 `store.isTaskSuperseded(idle.ownerId(), idle.taskId()) == true` 时返回 `false` 并触发驱逐关闭。

- [ ] **Step 2: 运行测试确认失败**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=ConversationTitleGeneratorTest,*Sandbox*Test`
  - Expected: FAIL

- [ ] **Step 3: 补全 Spec §5.4 全部持久化过滤、自动命名守卫与暖沙箱隔离**
  - 按 Spec §5.4 逐项更新 `TaskMapper`、`ConversationMapper`、`MybatisConversationStore`（含 `memoryUpdates` 过滤）、`ConversationForkStatements`、`ConversationWorkingSetMapper`、`MemoryReviewMapper`、`EpisodeMemoryMapper`、`MemoryEmbeddingMapper`、`MybatisConversationAutoTitleStore`、`ConversationTitleGenerator`、`SandboxIdleHandoff` / `SandboxStore` / `MybatisSandboxStore` / `SandboxMapper`。

- [ ] **Step 4: 重跑单元测试验证通过**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=ConversationTitleGeneratorTest,*Sandbox*Test,AgentTaskTest,ConversationHistoryTest`
  - Expected: PASS

---

### Task 3: 扩展统一消息入口 `POST /api/v1/agent/conversations/{id}/messages`、OpenAPI 生成与持久化集成测试

**Files:**
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/interfaces/http/conversation/dto/PostMessageRequest.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/interfaces/http/conversation/AgentController.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/conversation/dto/PostMessageCommand.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationMessageRequest.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationMessageRouter.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationMessageService.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/conversation/port/TaskReplacePort.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/MybatisTaskReplaceStore.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskAdmissionRepository.java`（校验未替换 100 / 总行 300 配额）
- Modify: `backend/backend-app/src/main/resources/static/openapi.yaml`
- Regenerate: `packages/api-client/backend-openapi.yaml` & `packages/api-client/src/generated/**`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/application/conversation/ConversationMessageReplaceTest.java`
- Test: `backend/backend-app/src/test/java/com/donts/backend/integration/AgentReplaceLastMessageAcceptanceIT.java`

**Interfaces:**
- Consumes: Task 1 (`AgentTask.prepareReplace`, `MessageAcceptedView`, `PostMessageResolution.TASK_REPLACED`) 与 Task 2 全部过滤与 Mapper 方法。
- Produces:
  - 扩展 `POST /api/v1/agent/conversations/{id}/messages` 请求字段：`replaceTaskId` (`string | null`)、`replaceTaskRevision` (`long | null`)
  - 扩展 `MessageAcceptedView` 响应字段：`resolution = "task_replaced"`、`supersededTaskId = oldTaskId`
  - 扩展 `TaskView` 字段：`supersededByTaskId`
  - 重新生成 `@dontskb/api-client` 强类型定义与镜像

- [ ] **Step 1: 编写失败的统一入口替换单元测试 `ConversationMessageReplaceTest`**
  - 覆盖：
    1. 成对参数校验：仅传 `replaceTaskId` 或仅传 `replaceTaskRevision`、或与 `steer`/`resume`/`status_query`/`workflow` 混用时抛 `INVALID_INPUT`。
    2. 意图路由防劫持：携带 `replaceTaskId` 时即使正文是「进度怎么样了」也强制路由为 `Plan.NewTask`。
    3. 正常替换 `completed` 与 `waiting_confirmation` 最近一轮，返回 `resolution == "task_replaced"` 与 `supersededTaskId == oldTaskId`。
    4. 幂等重放：相同 `operationId` 与请求指纹重放时经 `findSupersededTaskId` 原样返回 `task_replaced` 与 `supersededTaskId`；指纹不同抛 `OPERATION_CONFLICT`。
    5. 请求指纹包含 `replaceTaskId` 与 `replaceTaskRevision`。

- [ ] **Step 2: 运行单元测试确认失败**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=ConversationMessageReplaceTest`
  - Expected: FAIL

- [ ] **Step 3: 实现 `TaskReplacePort` / `MybatisTaskReplaceStore` 并接入 `ConversationMessageService` + OpenAPI 重新生成**
  - 保持 `ConversationMessageService.java` ≤ 600 行，把旧任务准入校验、`waiting_confirmation` 取消与提案作废、`markSuperseded`、记忆回顾/情景向量清理、首轮占位标题重置与旧任务 `TASK` SSE 追加收口到 `MybatisTaskReplaceStore`。
  - 同步更新 `backend/backend-app/src/main/resources/static/openapi.yaml` 并执行：
    `corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"`

- [ ] **Step 4: 编写 PostgreSQL 真实持久化 + HTTP 集成测试 `AgentReplaceLastMessageAcceptanceIT`**
  - 验证完整端到端事务闭环：
    1. 替换 `completed` 最近一轮后：`GET /snapshot` 排除旧任务、旧触发/引导消息与旧 `memoryUpdates`；SSE 增量按序推送旧任务 `supersededByTaskId` 更新 + 新消息 + 新任务（含回落后的 `contextUsage`）；后续任务历史窗口与工作集零旧任务痕迹；`forkConversation` 不复活旧消息；记忆回顾队列、情景记忆召回与情景向量表均已清理/排除旧任务。
    2. 替换 `waiting_confirmation` 任务后：挂起提案变为 `cancelled`，再确认旧提案返回冲突。
    3. 相同 `operationId` 重试原样返回 `task_replaced` 与同一新任务；修改正文重用 `operationId` 返回 `409`。
    4. 首轮替换后即时更新占位标题、置空 `auto_titled_task_id` 并允许新一轮再次自动命名；手动重命名过的会话标题不变。
    5. `/compact` 压缩后尝试替换锚点任务返回 `409`。

- [ ] **Step 5: 运行后端测试、Checkstyle 与集成测试**
  - Run: `cd backend && ./mvnw -pl agent,backend-app test checkstyle:check`
  - Run (需 Docker): `cd backend && ./mvnw -pl backend-app -Pintegration failsafe:integration-test failsafe:verify -Dit.test=AgentReplaceLastMessageAcceptanceIT`
  - Expected: PASS

---

### Task 4: Web 客户端接入（回填主输入框编辑、取消恢复、副作用提示、SSE/HTTP 同步与 E2E）

**Files:**
- Create: `apps/web/src/features/personal-agent/conversation/latest-task-edit.ts`
- Modify: `apps/web/src/features/personal-agent/composer/agent-draft-storage.ts`
- Modify: `apps/web/src/features/personal-agent/composer/composer-context-chips.tsx`
- Modify: `apps/web/src/features/personal-agent/composer/agent-composer.tsx`
- Modify: `apps/web/src/features/personal-agent/composer/use-composer-submit.ts`
- Modify: `apps/web/src/features/personal-agent/runtime/use-agent-task-actions.ts`
- Modify: `apps/web/src/features/personal-agent/runtime/task-stream-reconcile.ts`
- Modify: `apps/web/src/features/personal-agent/runtime/task-stream.ts`
- Modify: `apps/web/src/features/personal-agent/conversation/use-conversation-timeline.ts`
- Modify: `apps/web/src/features/personal-agent/conversation/conversation-compaction-popover.tsx`
- Modify: `apps/web/src/features/personal-agent/overview/overview-summary.ts`
- Modify: `apps/web/src/features/personal-agent/conversation/use-conversation-viewport.ts`
- Modify: `apps/web/src/features/personal-agent/conversation/conversation-timeline-list.tsx`
- Modify: `apps/web/src/features/personal-agent/conversation/agent-conversation.tsx`
- Modify: `apps/web/src/features/personal-agent/messages/task-message.tsx`
- Modify: `apps/web/src/features/personal-agent/messages/task-row.tsx`
- Test: `apps/web/src/features/personal-agent/conversation/latest-task-edit.test.ts`
- Test: `apps/web/src/features/personal-agent/runtime/task-stream.test.ts`
- Test: `apps/web/tests/e2e/redesign/agent-edit-last-message.spec.ts`

**Interfaces:**
- Consumes: Task 3 生成的 `@dontskb/api-client`（`AgentPostMessageRequest.replaceTaskId` / `replaceTaskRevision`、`AgentMessageAccepted.supersededTaskId`、`AgentTask.supersededByTaskId`）。
- Produces:
  - `SendOptions.replaceTask?: { id: string; goalRevision: number; hasSideEffects?: boolean }`
  - `canEditLatestTask(snapshot: TaskSnapshot | null, task: PersonalTask, hasPendingLocal: boolean): boolean`
  - `taskHasAppliedSideEffects(task: PersonalTask, createdSchedules: number, memoryUpdates?: readonly MemoryUpdateEvent[]): boolean`
  - `buildReplaceDraftPayload(task: PersonalTask, triggerMessage?: ConversationMessage, hasSideEffects?: boolean)`（提取初始正文与可恢复 `@` 上下文附件）

- [ ] **Step 1: 编写失败的 Web 单元测试**
  - `latest-task-edit.test.ts`：覆盖 `canEditLatestTask` 全边界、`taskHasAppliedSideEffects`、`buildReplaceDraftPayload`（未 `steer` 取 `triggerMessage.content`，已 `steer` 取 `task.goal`，还原 `sentReferences` 中的文档/卡片引用）。
  - `task-stream.test.ts`：覆盖 `mergeMessageReceipt` 处理 `resolution === 'task_replaced'` 与 `supersededTaskId`，以及 SSE 收到旧任务 `supersededByTaskId` 更新后立即隐藏旧任务、旧触发/引导消息与旧 `memoryUpdates`。

- [ ] **Step 2: 运行 Vitest 确认失败**
  - Run: `corepack pnpm --filter @dontskb/web test -- latest-task-edit task-stream`
  - Expected: FAIL

- [ ] **Step 3: 实现 Web 主输入框回填编辑、取消恢复与全视图过滤**
  - 在 `TaskMessage` / `TaskRow` / `ConversationTimelineList` / `AgentConversation` 为最近一条符合条件的用户消息展示静谧「编辑」按钮；点击后备份当前未发送草稿，将原正文、`sentReferences` 上下文与 `replaceTask` 回填至主输入框并聚焦。
  - 在 `ComposerContextChips` 展示「正在修改上一条消息 · 取消」条（有副作用时展示轻提示文案），点取消恢复原草稿且不触碰原回答。
  - 在 `use-agent-task-actions.ts` 发送 `POST /messages` 时透传 `replaceTaskId` 与 `replaceTaskRevision`，并用 `mergeMessageReceipt` 立即将旧任务标记 `supersededByTaskId`；当外部变化导致 `replaceTask` 失效或后端返回 `409` 时优雅提示并保留输入。
  - 在 `use-conversation-timeline.ts`、`conversation-compaction-popover.tsx`、`overview-summary.ts`、`task-stream-reconcile.ts`、`use-conversation-viewport.ts`、`conversation-timeline-list.tsx` 统一排除 `supersededByTaskId != null` 及其关联消息与 `memoryUpdates`。
  - 确保所有修改文件 ≤ 600 行。

- [ ] **Step 4: 编写并运行 Web 单元测试、类型检查与 Playwright E2E**
  - 新增 `apps/web/tests/e2e/redesign/agent-edit-last-message.spec.ts`（Mock `/api/**`）：覆盖点编辑回填主输入框 + 点取消恢复原草稿、副作用轻提示展示、改字并顺手切换模型后走 `POST /messages` 携带 `replaceTaskId` 替换重跑、另一端 SSE 推送 `supersededByTaskId` 实时替换、以及 `409` 冲突恢复。
  - Run: `corepack pnpm --filter @dontskb/web typecheck`
  - Run: `corepack pnpm --filter @dontskb/web test -- latest-task-edit task-stream`
  - Run: `corepack pnpm check:file-length`
  - Run Playwright E2E 回归（按 `docs/testing-and-environments.md` 执行）
  - Expected: PASS

---

### Task 5: Flutter 客户端接入（回填主输入框编辑、取消恢复、Timeline 过滤与测试）

**Files:**
- Create: `apps/flutter_client/lib/features/agent/agent_replace_task_support.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_outbox_payload.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_outbox_coordinator.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_controller.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_transcript.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_overview_summary.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_thread_entries.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_thread_widgets.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_thread_view.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_composer.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_composer_submission.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_screen_build.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_screen_run_composer.dart`
- Test: `apps/flutter_client/test/features/agent/agent_replace_last_message_test.dart`

**Interfaces:**
- Consumes: Task 3 扩展的 `POST /api/v1/agent/conversations/{id}/messages`（`replaceTaskId` / `replaceTaskRevision`）与 `supersededByTaskId` / `supersededTaskId`。
- Produces:
  - `AgentReplaceTaskTarget({required String taskId, required int goalRevision, required bool hasSideEffects})`
  - `canEditLatestAgentTask(AgentSnapshot? snapshot, Map<String, dynamic> task, {required bool hasPendingSubmission})` -> `bool`
  - `agentTaskHasAppliedSideEffects(Map<String, dynamic> task, {required int createdSchedules, required List<AgentMemoryUpdateEvent> memoryUpdates})` -> `bool`
  - `agentReplaceInitialText(Map<String, dynamic> task, Map<String, dynamic>? triggerMessage)` -> `String`

- [ ] **Step 1: 编写失败的 Flutter 单元与 Widget 测试**
  - `agent_replace_last_message_test.dart` 覆盖：
    1. `canEditLatestAgentTask` 全边界判定与 `agentTaskHasAppliedSideEffects`。
    2. `agentTranscript` 在存在 `supersededByTaskId` 任务时隐藏旧任务、旧触发消息及关联 `steer` 消息。
    3. `agent_outbox_payload` 在传入 `replaceTask` 时正确写入 `replaceTaskId` / `replaceTaskRevision` 并纳入幂等指纹，HTTP 收到 `task_replaced` 与 `supersededTaskId` 时立即更新快照。
    4. 主输入框进入编辑上一条消息模式展示「正在修改上一条消息」条与副作用轻提示，点「取消」无损恢复编辑前草稿。

- [ ] **Step 2: 运行 Flutter 测试确认失败**
  - Run: `cd apps/flutter_client && flutter test test/features/agent/agent_replace_last_message_test.dart`
  - Expected: FAIL

- [ ] **Step 3: 实现 Flutter 回填主输入框编辑、取消恢复与全视图过滤**
  - 在 `agent_outbox_payload.dart` / `agent_outbox_coordinator.dart` / `agent_controller.dart` 支持可选 `replaceTask` 参数，并在收到 `supersededTaskId` 时同步标记本地旧任务 `supersededByTaskId`。
  - 在 `agent_transcript.dart` 与 `agent_overview_summary.dart` 中过滤 `task['supersededByTaskId'] != null` 及其关联消息。
  - 在 `agent_thread_entries.dart` / `agent_thread_widgets.dart` 为最近一条可编辑用户消息挂载「编辑」入口；点击后备份当前草稿并回填主输入框（含原正文与可恢复引用），在 `agent_composer.dart` 顶部展示「正在修改上一条消息 · 取消」条与副作用轻提示。
  - 确保所有修改的 Flutter 文件 ≤ 600 行。

- [ ] **Step 4: 运行 Flutter 测试与静态分析**
  - Run: `cd apps/flutter_client && flutter test test/features/agent/agent_replace_last_message_test.dart`
  - Run: `cd apps/flutter_client && flutter analyze lib/features/agent`
  - Run: `corepack pnpm check:file-length`
  - Expected: PASS

---

### Task 6: 文档同步与全栈最终核验

**Files:**
- Modify: `docs/agent-runtime.md`
- Modify: `docs/agent-frontend.md`
- Modify: `backend/docs/agent-runtime.md`（若列出 `agent_tasks` 字段或消息请求字段）

- [ ] **Step 1: 同步更新专题文档**
  - 在 `docs/agent-runtime.md` 说明 `POST /conversations/{id}/messages` 的 `replaceTaskId` / `replaceTaskRevision` 替换最近一轮语义、上下文隔离与不自动回滚副作用规则。
  - 在 `docs/agent-frontend.md` 说明 Web 与 Flutter 最近一条消息「编辑 → 回填主输入框 → 取消无损/发送替换」交互与副作用轻提示。
  - 同步更新 `backend/docs/agent-runtime.md` 中相关表字段说明（如涉及）。

- [ ] **Step 2: 运行全范围最终核验**
  - Run: `cd backend && ./mvnw -pl agent,backend-app test checkstyle:check`
  - Run (Docker): `cd backend && ./mvnw -pl backend-app -Pintegration failsafe:integration-test failsafe:verify -Dit.test=AgentReplaceLastMessageAcceptanceIT`
  - Run: `corepack pnpm --filter @dontskb/web typecheck && corepack pnpm --filter @dontskb/web test`
  - Run: Web Playwright E2E（新增 `agent-edit-last-message.spec.ts` + 既有 `agent.spec.ts` 回归）
  - Run: `cd apps/flutter_client && flutter test test/features/agent/`
  - Run: `corepack pnpm check:file-length && git diff --check`
  - Expected: 全部通过，无新增告警或越界文件行数。
