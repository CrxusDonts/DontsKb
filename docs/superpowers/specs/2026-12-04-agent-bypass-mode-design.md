# Agent Bypass（免审批 / YOLO）模式设计稿

## 1. 背景与意图

当前 DontsKb 个人 Agent 对所有正式写入动作（文章新建/修改、收集箱新建、外部 MCP 写入、卡片转文章与改图固定工作流）均强制暂停并等待人工点击确认。高频整理知识库、批量写文或后台定时任务自动产出笔记时，逐条确认会频繁打断工作流。

本设计引入极简的两档审批模式——**默认审批（`default`）**与 **Bypass（`bypass`）**：账号设置决定新对话默认模式，聊天输入框底栏随时按对话切换。开启 `bypass` 后，通过服务端完整校验的写入操作自动落库并继续执行，同时保留不可变提案、权威回执、文章历史版本与一键回溯能力，且保留 Agent 主动提问澄清与外部连接范围选择。

## 2. 目标、非目标与反目标

### 目标
1. **两档极简模型**：仅 `default`（默认审批）与 `bypass`（免审批自动写入）。
2. **账号默认 + 会话切换 + 任务冻结**：
   - 账号设置保存默认模式（初始为 `default`），新对话继承该默认值；
   - 输入框底栏（模型选择器旁）随时切换当前对话模式；
   - 普通任务与会话内定时任务在入队时将当时会话模式冻结到 `CapabilitySnapshot`。
3. **Bypass 作用边界**：
   - **自动执行**：`document_create`、`document_edit`（含 `organize_capture`、`replace_article_diagram` 固定工作流）、`capture_note`、已授权连接及业务范围内的 `mcp_action`。
   - **保持暂停**：`ask_user`（提问澄清）与 `mcp_access`（首次需人工选定外部连接与仓库范围）。
4. **可审阅与可回溯**：自动写入继续走完整校验、CAS 冲突检查与不可变 `agent_proposals` / `OperationReceipt`；Bypass 自动修改的已有文章在对话内展示 Cuelark `Checkpoint` 条，支持直接查看变更和一键恢复到改前版本。
5. **三端同步交付**：Java 后端（含 OpenAPI 与 `@dontskb/api-client`）、Web 前端（Cuelark 组件）与 Flutter 原生客户端（复刻 Cuelark 样式与交互）。

### 非目标
- 不做第三档（如仅站内自动写）或逐工具/逐文章的细粒度勾选面板。
- 不做整段对话时间倒流；`Checkpoint` 一键恢复仅针对单次自动修改的文章版本（复用知识库已有版本恢复接口），不撤销外部 MCP 调用或删除已新建页面。
- 不改变既有 `CaptureGrant`（1 小时收集授权）接口与行为；`default` 模式下沿用原逻辑，`bypass` 模式下无需额外申请即可自动落库。

### 反目标
- **绝不在 AgentScope 权限层把写入工具改成 `ALLOW` 绕过提案系统**（避免丢失 diff、回执、完成证据与外部操作防重发机制）。
- **绝不静默覆盖用户新编辑或未保存本地草稿**（自动改文或点击恢复遇修订冲突必须明确阻断/提示）。
- **绝不让旧对话因修改账号默认设置而静默升级为 Bypass**。
- **绝不因多标签页不同步或“刚切完模式就发消息”导致静默按旧模式执行 Bypass**。

## 3. 方案比选（已确定方案 A）

- **方案 A（已选）**：保留不可变提案与回执，按任务冻结的 `approvalMode=bypass` 在服务端自动落库；Web 输入框用 Cuelark `DropdownMenu` 胶囊防误触、设置页用 `ToggleGroup`、自动改文用 Cuelark `Checkpoint` 回溯条（查看变更 + 恢复改前）；Flutter 原生复刻。
- **方案 B（放弃）**：输入框用一键 `Toggle`，不引入 `Checkpoint` 回溯条。交互少一步，但易误触且缺少自动改文后的即时回退感。
- **方案 C（排除）**：AgentScope 权限层直接 `ALLOW` 绕过提案层，破坏现有工程与安全底线。

## 4. 详细设计

### 4.1 领域模型与增量迁移（`V26__agent_approval_mode.sql`）
- 新增领域枚举 `ApprovalMode`：`DEFAULT("default", "默认审批")`、`BYPASS("bypass", "Bypass 免审批")`。
- 新增增量迁移 `backend/backend-app/src/main/resources/db/migration/V26__agent_approval_mode.sql`：
  1. `agent_approval_settings(owner_id PK, default_mode VARCHAR(16) NOT NULL DEFAULT 'default', revision BIGINT NOT NULL DEFAULT 1, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())` 及幂等操作表 `agent_approval_settings_operations(owner_id, operation_id, request_fingerprint, receipt JSONB, created_at, PK(owner_id, operation_id))`。
  2. `agent_conversations` 新增 `approval_mode VARCHAR(16) NOT NULL DEFAULT 'default'`（CHECK 仅允许 `default`/`bypass`）与可空 `initial_approval_mode VARCHAR(16)`（用于创建会话幂等重放指纹核对）。
  3. `agent_proposals` 新增 `auto_approved BOOLEAN NOT NULL DEFAULT false`。
  4. `agent_tasks` 新增 `expected_approval_mode VARCHAR(16)`（用于消息入队幂等重放比对）。
  5. 扩展 `agent_events_kind_check` 支持 `approval_mode_changed`。

### 4.2 继承、切换、冻结与公开 HTTP / SSE 契约
- **账号默认设置**：
  - `GET /api/v1/agent/approval-settings` -> `ApprovalSettingsView { defaultMode, revision, updatedAt }`（无记录时返回 `defaultMode="default", revision=0, updatedAt=null`）。
  - `PUT /api/v1/agent/approval-settings` -> `{ operationId, baseRevision, defaultMode }`（UUID 幂等 + 乐观锁），仅影响后续新对话。
- **会话创建与分支**：
  - `POST /api/v1/agent/conversations` 新增可选 `initialApprovalMode`；未传时读取账号当前 `defaultMode` 写入 `approval_mode`（`initial_approval_mode` 存 `NULL`）；重放同 `operationId` 校验一致，否则返回 `409 OPERATION_CONFLICT`。
  - `POST /api/v1/agent/conversations/{id}/forks`：分支继承源会话当前的 `approval_mode`（与分支继承模型选择一致）。
- **会话模式切换与多端同步**：
  - `PUT /api/v1/agent/conversations/{id}/approval-mode` -> `{ approvalMode }`：在会话行锁内更新 `approval_mode` 与 `updated_at = clock_timestamp()`，同事务追加会话级 SSE 事件 `approval_mode_changed`（`taskId = null`，携带 `approvalMode`），并返回最新 `ConversationView`。
  - `POST /api/v1/agent/conversations/{id}/messages` 新增可选 `expectedApprovalMode`（纳入任务准入幂等指纹）：传入时在会话锁内校验与当前会话 `approval_mode` 一致，不一致返回 `409 OPERATION_CONFLICT`，彻底防止多标签页不同步或切换竞态下的静默 Bypass 执行。
- **既有视图扩展（向后兼容）**：
  - `ConversationView` 新增 `approvalMode`（会话列表/快照直接携带，无需额外请求）。
  - `ProposalSummary` 新增 `autoApproved: boolean` 与 `updatedAt: Instant`（为 `Checkpoint` 提供落库时刻）。
  - `CapabilitySnapshot` 新增 `ApprovalMode approvalMode`（历史快照缺失时默认归并 `DEFAULT`，`schemaVersion` 保持 2）。`MybatisTaskStore.freezeTaskDependencies` 在会话锁内读取会话 `approval_mode` 冻结给任务（自然覆盖 `ScheduleDispatch` 定时任务）；**已有任务在 `resume` / `steer` 时仍保持其原始入队冻结模式**，不中途改写快照。
- 变更 `openapi.yaml` 后运行 `@dontskb/api-client` 生成脚本同步类型。

### 4.3 后端自动执行与安全边界
所有 4 个写入工具在 `HarnessFactory.permissions()` 中保持 `ASK` 拦截，确保每次写入必经服务端校验与不可变提案冻结：

1. **`apply_document_candidate`（`document_create` / `document_edit`）**：
   - 先走 `DocumentCandidates.request` 校验候选并冻结提案（准备/提交前若检测到文章修订变化，沿用既有 `NeedsCorrection(REVISION_CONFLICT)` 机制让模型重读最新修订；仅提交窗口冲突走下方停机路径）。
   - `approvalMode == BYPASS` 时，调用 `ProposalDecisions.autoApplyDocument(lease, proposalId)`：在事务与租约围栏内核验发起设备会话仍活跃、提案未过期，执行 `knowledge.createDocument` / `edits.commit` + `documentArtifacts.bind`，标记 `APPLIED`、`auto_approved = true`、写 `OperationReceipt` 并追加 `RESULT` 事件。
   - 若提交瞬间发生 `baseRevision` 修订漂移：`autoApplyDocument` **不直接强改运行中任务状态**，而是仅将提案标为 `CONFLICTED`、作废其余待批提案并返回冲突结论；由 `AgentScopeEngine` 立即中止本批次工具并返回 `EngineRunResult.Failed("revision_conflict", ...)`，经 `TaskRunner -> TaskDelivery.assess -> MybatisTaskStore.finish` 统一收口（完整关闭 `agent_runs`、保留本任务先前成功写入的 `PARTIAL_DELIVERED` 交付状态，并正确落盘 `blocker = revision_conflict`）。
   - 若成功 `APPLIED`：`AgentScopeEngine` 置 `external.set(true)`，同循环注入 `ConfirmResult(true)` -> `TOOL receipt` 继续执行后续步骤。
2. **固定文档工作流（`organize_capture` / `replace_article_diagram`）**：
   - `DocumentWorkflowExecutor.run` 发布提案后，若 `BYPASS` 则调用 `autoApplyDocument`：成功直接返回 `EngineRunResult.Completed(...)` 由 `TaskDelivery` 完结；冲突返回 `EngineRunResult.Failed("revision_conflict", ...)`。
3. **`create_capture_note`（`capture_note`）**：
   - `ProposalDecisions.autoCapture(lease, proposalId, boolean bypass)` 先核验发起设备会话有效；`bypass == true` 时无需 `CaptureGrant` 直接落库、标 `auto_approved = true`、写回执并追加 `RESULT` 事件，返回 `external.set(true)`；`default` 保持原 `CaptureGrant` 逻辑。
4. **`prepare_connection_action`（`mcp_action`）**：
   - 为避免与 `ExternalActionWorker` 产生状态/预算竞态以及污染 `agent_task_deliveries` 为 `unknown`：
     - `prepareApproval` 阶段在 `BYPASS` 下先冻结 `PENDING` 提案并标记 `auto_approved = true`（此时暂不入队远程队列），返回 `PausedForDecision`。
     - 在 `MybatisTaskStore.finish()` 将任务原子切换为 `WAITING_CONFIRMATION` 且关闭 `agent_runs` 的**同一事务末尾**，扫描当前目标修订下 `status='pending' AND kind='mcp_action' AND auto_approved=true` 的提案，复核设备会话、连接未撤销、动作定义、业务范围与冻结 `mcpScopes` 后，再写入 `agent_external_operations`（`queued`）、推进提案为 `EXECUTING` 并追加 `APPROVAL` 事件。
     - `ExternalActionWorker` 随后安全领取并执行远程调用，完成后自动写回执并 `requeue` 唤醒任务继续；发包后失联仍进入 `UNKNOWN` 等待人工核实。因 `EXECUTING` 不计入会话 `attention` 的“待你确认”，界面不会误报审批提醒。
5. **`ask_user` 与 `request_mcp_access`**：保持原暂停流程不变。
6. **引擎多连写循环护栏修复**：`AgentScopeEngine.executeLease` 在观察到新一轮 `ModelCallStartEvent` 时清零连续 `externalPhases` 计数，既保留单次外部握手 `>= 3` 的死循环保护，又支持 Bypass 下单任务连续写入多篇文章/收集条目（受 `MAX_PROPOSALS_PER_TASK = 10` 与工具预算约束）。
7. **执行时间线与提示词**：
   - `ExecutionHistoryMapper` 将提案关联扩展至 `apply_document_candidate`、`create_capture_note`、`prepare_connection_action` 与 `ask_user` 并读取 `p.auto_approved`，`ExecutionItemRow` 通过 `outputPreview` 文本直接展示“自动应用（Bypass）”/“自动执行中（Bypass）”（不改 `AgentExecutionItem` OpenAPI schema）。
   - `AgentPromptComposer` 在 `BYPASS` 模式下追加简短系统规则：说明写入校验通过后自动生效并返回 `status=applied` 回执，无需提示用户点确认；遇真实歧义仍用 `ask_user`，遇冲突或未知结果如实说明并停止。

### 4.4 Web 前端（`apps/web/src/features/personal-agent/`）
- **Cuelark 组件**：
  - 新增 `cuelark/checkpoint.tsx`（源自 `cuelark/ui`，复用 `theme.css` 已有的 `.cue-dash-b` 与 `.cuelark-agent` 色彩令牌，更新 `cuelark/UPSTREAM.md`）。
  - 复用 `cuelark/dropdown-menu.tsx`、`cuelark/toggle-group.tsx`、`cuelark/badge.tsx`。
- **输入框模式菜单（`composer/agent-approval-control.tsx`）**：放在 `AgentComposer` 底栏 `AgentModelControl` 左侧；`default` 态中性盾牌胶囊、`bypass` 态告警色闪电胶囊，下拉展示两档及简短说明。新对话 `__new__` 读取 `approval-settings` 并将 `initialApprovalMode` 冻结到 `:create` 持久意图；已有对话串行提交 `PUT /approval-mode` 再发消息，发消息携带 `expectedApprovalMode`，并响应 `approval_mode_changed` SSE 事件保持多标签页同步。
- **设置页默认模式（`settings/approval-settings.tsx`）**：接入 `PersonalAgentSettings`，采用 Cuelark `ToggleGroup`（`variant="segmented"`，带 GSAP 滑块）即时保存，附说明仅影响新建对话。
- **对话内 `Checkpoint` 与回执**：
  - 自动修改的已有文章（`document_edit` + `applied` + `autoApproved` + `baseRevision >= 1`）渲染 Cuelark `Checkpoint` 条：`已自动修改《标题》`（点击打开文章）+ 时间 + 「查看变更」（打开既有 `ReviewPanel` diff）+ 「恢复改前」。
  - 点击「恢复改前」：先走 `beforeConfirm` 本地草稿保护，再调用 `POST /api/v1/documents/{targetId}/versions/{proposal.baseRevision}/restore`（传 `{ baseRevision: proposal.receipt.revision }`）；若遇 `409` 提示“文章此后已有新修改，请打开文章历史手动确认”，成功则 `publishAgentWrite` + 刷新工作区缓存并标记「已恢复至 v{baseRevision}」。
  - 自动新建文章、收集箱与外部 MCP 沿用紧凑回执并附 `Bypass` 徽标。
- **自动刷新打开中的编辑器与侧栏树**：`usePersonalAgent` 记录已见已应用提案 ID（首载快照预填）；SSE 收到新 `applied` 文档/收集提案时，触发 `publishAgentWrite`（安全重载未改草稿的打开文档，有本地未保存编辑时触发冲突保护）与工作区查询失效，且不中断 SSE 连接。

### 4.5 Flutter 客户端（`apps/flutter_client/lib/features/agent/`）
与 Web 端保持协议与交互完全对等，基于 `KbTokens` 与 `shadcn_ui` 复刻 Cuelark 组件：
- `AgentApprovalModePicker`（`ShadPopover` 胶囊，放 `AgentComposerCard` 模型选择器旁，`bypass` 态用 `kb.warningTint`/`kb.warning` + `LucideIcons.zap`）。
- `AgentApprovalSettings`（复刻 Cuelark `ToggleGroup` 的 `AnimatedAlign` 分段滑块控件，接入 `AgentSettings`）。
- `AgentCheckpoint`（复刻 Cuelark `Checkpoint`：`CustomPainter` 虚线 + 居中圆角胶囊，含打开文章、查看变更、恢复改前及 `409` 冲突提示）。
- `AgentProtocol` / `AgentController` 同步支持 `approval_mode_changed` SSE 事件、`expectedApprovalMode`、首条提交 `_localCreate` 持久化 `initialApprovalMode`、以及 `_AgentScreenState` 观察新到达的已应用提案自动触发 `onBusinessApplied` / `DocumentEditorSession.refreshAfterAgent`。

### 4.6 拍板的 5 项工程细节
1. 分支会话继承源会话当前的 `approvalMode`；
2. 已有任务受阻续跑或补充时沿用入队冻结的 `approvalMode`；
3. 发送消息携带 `expectedApprovalMode` 校验，切换模式推送 `approval_mode_changed` SSE 同步多端；
4. 外部 MCP 写入在 `MybatisTaskStore.finish()` 原子切为 `WAITING_CONFIRMATION` 时入队远程执行；
5. `Checkpoint`「恢复改前」携带当前文档修订做 CAS 保护，后续被改过则返回 409 提示而不覆盖。
