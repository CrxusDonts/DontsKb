# 统一 Agent 实施计划

> 依据 `docs/superpowers/specs/2026-11-10-unified-agent-design.md`。每个任务自包含，按顺序做，做完一个提交一个。

**Goal:** 用一个通用 Agent 取代五种固定任务类型，模型自己选择工具；所有写入仍经提案确认；思考过程可见，事件实时推送。

**Architecture:** 保留 AgentScope harness 与现有工具实现，新增一个合并全部工具的执行入口和一种新的提案类型，事件通道从数据库轮询改为进程内通知。

**Tech Stack:** Java 25、Spring Boot、MyBatis、Flyway、AgentScope、JUnit。

## 全局约束

- 只改 `agent`、`knowledge` 的对外 API 层和 `backend-app` 的迁移与 `openapi.yaml`。
- 不修改五种旧类型的现有执行路径，历史任务必须原样跑完。
- 写入一律走提案。`prepare_document_create` 不得直接调用 `createDocument`。
- 预算、租约、幂等、围栏校验保持现状。
- 迁移只追加，从 V33 开始。
- 每个任务结束运行：`./mvnw -pl agent -am test` 与 `./mvnw -pl backend-app -am test`，两者都要通过。

---

### 任务 1：统一执行入口

**文件：**
- 新建 `agent/src/main/java/com/donts/backend/agent/infrastructure/engine/AgentToolCatalog.java`
- 修改 `agent/.../engine/TaskExecutionMiddleware.java`
- 修改 `agent/.../engine/HarnessFactory.java`
- 修改 `agent/.../engine/AgentScopeEngine.java`
- 修改 `agent/.../domain/task/model/TaskKind.java`
- 修改 `agent/.../persistence/task/TaskLifecycle.java`
- 修改 `agent/.../persistence/task/MybatisTaskStore.java`
- 新建 `backend-app/src/main/resources/db/migration/V33__agent_unified_kind.sql`
- 修改 `backend-app/src/main/resources/static/openapi.yaml`
- 删除 `agent/.../engine/TaskKindResolver.java` 及其测试

**要求：**

1. `TaskKind` 增加 `AGENT("agent")`。`fromCode` 对五种旧值和 `agent` 正常返回，对 `auto` 抛出与未知值相同的 `INVALID_INPUT`。
2. `TaskSubmission.normalize`：缺省类型为 `agent`；传入 `auto` 或未知值按现有校验拒绝；传入五种旧值时也拒绝（返回 400），旧值只存在于历史数据。
3. V33：`agent_tasks_kind_check` 与 `agent_tasks_requested_kind_check` 改为允许 `agent` 加五种旧值，不再允许新写入 `auto`（历史行如有 `auto`，迁移时更新为 `agent`）。
4. `AgentToolCatalog.NAMES` 返回设计文档第 3 节的全部工具名，常量引用各工具类已有的名字，不写死字符串。
5. `TaskExecutionMiddleware`：当 `lease.kind()` 为 `agent` 时只放行 `AgentToolCatalog.NAMES`；旧类型保持现有判断。
6. `HarnessFactory.agent(...)`：装配目录中的全部工具，读取类 `ALLOW`、写入类 `ASK`，系统提示词用设计文档第 8 节原文，构建后校验工具名集合恰好等于目录。
7. `AgentScopeEngine.harness`：`agent` 走 `HarnessFactory.agent`，其余分支不动。删除 `TaskKindResolver` 的调用点和类本身，`kind_resolved` 事件不再产生。
8. `TaskLifecycle` 完成判定：`agent` 类型只保留 `TaskPolicy.answerComplete` 的通用条件（目标修订一致、有回答、非取消、无阻塞），不进入 `editComplete` 和 `researchComplete`，不调用 `CompletionReviewer`。

**测试：**
- 提交 `kind=agent` 与缺省类型都被受理，`kind=auto` 和 `kind=edit` 被拒绝。
- `agent` 任务的工具白名单：目录内工具通过预算预留，目录外工具返回 `Tool ACL denied`。
- 构建出的 harness 工具集合与目录一致。
- `agent` 任务在模型直接给出文本时完成，不触发复核。

**提交信息：** `feat(agent): 用统一工具集取代按类型分派`

---

### 任务 2：新建页面提案

**文件：**
- 修改 `agent/.../engine/contentedit/EditTools.java`
- 修改 `agent/.../application/approval/ApprovalService.java`
- 修改 `agent/.../infrastructure/persistence/approval/MybatisApprovalStore.java`
- 新建 `backend-app/src/main/resources/db/migration/V34__agent_document_create_proposal.sql`
- 修改 `openapi.yaml` 中提案类型枚举

**要求：**

1. `prepare_document_create(title, markdown)`：校验标题 1 到 200 字符、正文 1 到 20000 字符；按空行拆段，每段一个 `EditorNodeType.PARAGRAPH`；生成服务端 `operationId`；父级与位置传 `null`。
2. 复用 `ApprovalService.prepareEdit` 的冻结、摘要和超限转存逻辑，提案 `kind` 为 `document_create`。预览阶段不调用 `KnowledgeEditApi.preview`，直接保存标题和正文作为预览。
3. 确认时调用 `KnowledgeApi.createDocument(owner, operationId, title, content, null, null)`，回执结构与现有编辑回执一致。
4. 拒绝、重复确认、摘要不匹配沿用现有分支。
5. V34：`agent_proposals_kind_check` 增加 `document_create`。

**测试：**
- 提案生成后知识库没有新文档。
- 确认后文档存在，标题和段落与输入一致；用同一 `operationId` 再确认一次不产生第二篇。
- 标题为空、正文超长被拒绝。
- 拒绝后知识库没有新文档。

**提交信息：** `feat(agent): 支持新建页面提案`

---

### 任务 3：思考过程与实时推送

**文件：**
- 修改 `agent/.../engine/AgentScopeEngine.java`
- 修改 `agent/.../persistence/task/MybatisTaskStore.java`
- 新建 `agent/.../infrastructure/events/EventSignal.java`
- 修改 `agent/.../interfaces/http/conversation/AgentEventsController.java`
- 新建 `backend-app/src/main/resources/db/migration/V35__agent_thinking_event.sql`

**要求：**

1. V35：`agent_events_kind_check` 增加 `thinking_delta`，去掉 `kind_resolved`（迁移前把历史 `kind_resolved` 行改为 `activity`）。
2. `consume` 中识别思考增量事件，调用 `tasks.thinking(lease, text)`。思考文本单独累计，上限 65536 字节，不写入回答字段。
3. `EventSignal`：按会话 ID 维护通知。`events.append` 成功后调用 `signal(conversationId)`。使用 `ConcurrentHashMap` 加每会话一个许可，不引入新依赖。
4. `AgentEventsController.observe`：发完积压后 `EventSignal.await(id, 15s)`；返回时立即续读，超时则发心跳。删除 `Thread.sleep(1000)`。连接结束时取消等待注册。
5. 事件载荷不变，思考与回答都用 `EventPayload.text`。

**测试：**
- 脚本模型先产出思考再产出文本时，事件顺序为若干 `thinking_delta` 后跟 `message_delta`，回答字段不含思考文本。
- 思考超出上限后任务仍完成。
- 发布信号后，等待中的观察者在 1 秒内返回（用虚拟时钟或直接计时，阈值放宽到 2 秒）。

**提交信息：** `feat(agent): 实时推送事件并展示思考过程`

---

### 任务 4：前端适配

在前端仓库 `DontsKb` 的 `redesign` 分支进行，任务文件另写。要点：新建任务不传 `kind`；按事件渲染执行步骤；新增 `document_create` 提案卡片；`thinking_delta` 渲染为可展开的“思考中…”。

---

### 任务 5：端到端与验收

1. `scripts/test_agent.py` 增加 `agent` 场景：脚本模型按工具名路由，依次返回搜索、`prepare_document_create` 和收尾文本；断言提案在确认前不可见、确认后文档存在。
2. 真实模型验收清单（人工）：
   - 无附件提问，2 秒内出现思考内容或正文。
   - “把这段内容记成一篇笔记”生成新建页面提案，确认后页面出现。
   - 带附件要求修改原文，生成修改提案且不新建页面。
   - 要求调用外部服务时，未确认前没有任何外部写入。
   - 断线重连后内容完整。

**提交信息：** `test(agent): 增加统一 Agent 的端到端场景`
