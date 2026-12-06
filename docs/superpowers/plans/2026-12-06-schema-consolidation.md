# DontsKb 数据库 Schema 深度整合实施计划（119 → 81 张表）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在零 OpenAPI 变更、零安全/锁语义降级、100% 无损保留既有生产数据的前提下，采用「受控 KV（`type + jsonb value`）+ 结构化强实体」原则将 DontsKb 数据库从 119 张表精简至 81 张表（净减 38 张），先分 6 批增量迁移（`V5`–`V10`）逐批全量验证，最终压回干净单文件 `V1__initial_schema.sql` 并备妥经实测验证的生产原子切库脚本。

**Architecture:** 严格遵守 ArchUnit 的模块化单体表归属边界（`sqlMappersMustOnlyReferenceOwnModuleTables`），全部整合均发生在各自模块内部（`agent` -33、`knowledge` -4、`identity` -1，`capture`/`publishing`/`asset` 维持不变）。前 6 个任务各自交付 1 个无损增量 Flyway 迁移（`V5`–`V10`）、对应 MyBatis Mapper/Store 适配、受影响 SQL 视图/函数同步升级及全量受影响单测与隔离 `pgvector/pgvector:0.8.2-pg17` 集成测试；任务 7 将经全量验收的 `V1`–`V10` 导出为全新单文件 `V1__initial_schema.sql`，编写并由 `ProdCutoverParityIT` 实测生产 `V1`–`V4` → 新 `V1` 100% 无损切库脚本并同步文档（生产切库与 `git push` 留待用户显式授权窗口执行）。

**Tech Stack:** Java 25, Spring Boot 4, MyBatis, Flyway, PostgreSQL 16/17 + `pgvector 0.8.2` (`halfvec` HNSW), Testcontainers, ArchUnit, JUnit 5.

**Spec:** `docs/superpowers/specs/2026-12-06-schema-consolidation-design.md`

## Global Constraints

- 全程在独立本地分支 `feat/schema-consolidation` 开发（不推送到自动部署的 `origin/main`，直至 7 个任务全绿并获用户生产停写切库最终确认）。
- 公开 HTTP 契约（`/api/v1/**`、`openapi.yaml`、`@dontskb/api-client`、Web、Flutter、CLI）**零破坏性变更**；`OpenApiContractTest` 每批保持全绿。
- 严守 `backend/AGENTS.md` 与架构门禁：单生产源文件 <= 600 行、Checkstyle `code-quality` & `agent-conventions` 0 违规、Spotless 0 违规、`ArchitectureTest` / `AgentStoreNamingTest` / `DtoConstructionArchitectureTest` / `ProductionExpressionStyleTest` 0 违规；禁止在领域/应用层透传裸 `Map<String, Object>`，KV `jsonb` 一律经 `JsonUtils` 编解码为强类型 `record`。
- 每个增量迁移（`V5`–`V10`）在执行 `DROP TABLE` 前必须先完成：① `INSERT ... SELECT` / `UPDATE` 无损数据迁移；② 重建所有依赖被删表的 PostgreSQL 视图与函数；③ 绝不使用 `TRUNCATE ... CASCADE`。
- 禁止修改既有测试库/日常库/生产库；所有集成测试均在临时隔离 `pgvector/pgvector:0.8.2-pg17`（及按需 `redis:7.4.2-alpine`）容器上运行，每次改 `agent`/`knowledge`/`identity` 后须先执行 `./mvnw -pl <module> -am install -DskipTests` 再跑 `-pl backend-app` 的 Failsafe 集成测试以避免 `~/.m2` 读到旧 JAR。
- 生产发版前绝不执行破坏性操作；未获授权不推送、不重启或修改生产容器。

## Review Focus

1. **同一 `operationId` 跨 `model_profile` 与 `model_provider` 复用及 30 天 TTL 边界**：`agent_idempotency_operations` 合并后，必须仍阻止同一 `operationId` 同时用于模型配置和模型服务商操作，且 `memory` 保留 120 天（> 90 天复核窗）、`approval_action` 豁免 TTL 清理、历史无 `created_at` 的 `knowledge_operations` 排除 `uploading` 状态。→ 覆盖于 Task 1、Task 6。
2. **`revision = 0` 与 `revision = 1` 双轨初始版本及依赖视图**：`agent_account_settings` 必须 `CHECK (revision >= 0)` 以保持 `approval`/`execution`/`model_catalog` 的 `0` 起步语义，同时 `V6` 与 `V8` 须平滑重建 `agent_memory_review_sources`，`V7` 须平滑重建 `agent_memory_reviews_waiting_for_model` 与 `agent_workspace_model_requests`（精确还原 `INNER JOIN` 过滤）。→ 覆盖于 Task 2、Task 3、Task 4。
3. **`agent_model_calls` 直连模型单阶段预留路径与 `agent_model_profile_versions` 循环外键**：直连模型仅调用 `reserveModel` 不写 `binding` 时能正常入库结算且不污染仅统计已绑定调用的视图；模型配置合并后的循环外键设 `DEFERRABLE INITIALLY DEFERRED` 且 `profile_id` 可空，兼容无主配置版本的历史夹具。→ 覆盖于 Task 3。
4. **`agent_tool_calls` 双向唯一语义与 `agent_budget_limit()` SQL 函数**：`tool_attempt` 允许同 `call_id` 多次重试记账，其余 4 类严格执行 `UNIQUE (task_id, goal_revision, call_kind, call_id) WHERE call_kind <> 'tool_attempt'` 且 `call_id`/`tool_name` 为 `varchar(200)` 不截断；`agent_budget_limit(task, metric)` 从 `agent_tasks.attributes` 精确读取各 `budget_epoch` 与 `sandbox.activated`。→ 覆盖于 Task 4。
5. **生产 `V1`–`V4`（119 表）到新单文件 `V1`（81 表）的 100% 无损原子切库等价性**：切库脚本必须在保留全部文档/版本/块/附件/收集/发布/账号/模型服务商/配置/工具服务/技能/记忆/3072 维向量/会话/任务数据的同时，与全新空库启动新 `V1` 达成逐表、逐列、逐约束、逐索引、逐视图、逐触发器、逐函数的 100% 结构等价，且 Flyway 校验零告警。→ 覆盖于 Task 7。

---

### Task 1: 批次 1（`V5`）— `agent` 幂等回执 9 合 1 与分作用域 TTL 清理（`-8 张表`）

**Files:**
- Create: `backend/backend-app/src/main/resources/db/migration/V5__agent_idempotency_operations.sql`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/idempotency/AgentIdempotencyMapper.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/idempotency/AgentIdempotencyMaintenance.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/approval/ApprovalMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/approval/ApprovalSettingsMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/embedding/EmbeddingSettingsMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/memory/PersonalMemoryMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/model/ModelProfileMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/model/TaskModelSelectionMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/serviceconfig/ToolServiceSettingsMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/ExecutionPolicyMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/execution/memory/MemoryReviewWorker.java`（在定期维护钩子中调用分作用域 TTL 清理）
- Modify: `backend/backend-app/src/test/java/com/donts/backend/bootstrap/MigrationBaselineContractTest.java`
- Modify: `backend/backend-app/src/test/java/com/donts/backend/integration/AgentPersistenceAcceptanceIT.java`, `AgentToolServiceSettingsAcceptanceIT.java`, `ModelProfilesPersistenceTest.java`
- Modify: `backend/scripts/acceptance/agent/model_settings.py`, `backend/scripts/acceptance/agent/service_settings.py`, `backend/scripts/test_agent.py`
- Test: `backend/backend-app/src/test/java/com/donts/backend/integration/AgentIdempotencyOperationsIT.java`

**Interfaces:**
- Produces:
  - 表 `public.agent_idempotency_operations(owner_id, scope, scope_key, operation_id, fingerprint, receipt jsonb, created_at)`，PK `(owner_id, scope, scope_key, operation_id)`，索引 `(scope, created_at)`。
  - `AgentIdempotencyMapper.pruneExpired()`：按分作用域 TTL 删除过期回执（`model_catalog_cursor` > 1 天，`memory` > 120 天，豁免 `approval_action`，其余 > 30 天）。
  - 预留 `scope` 常量供 Task 3（`model_catalog_cursor`）与 Task 5（`stream_batch`）直接复用。

- [ ] **Step 1: 编写迁移契约与集成测试（先红）**
  - 更新 `MigrationBaselineContractTest` 期望包含 `V5__agent_idempotency_operations.sql`。
  - 新增 `AgentIdempotencyOperationsIT`：断言 `V5` 后 9 张旧表均已移除、`agent_idempotency_operations` 存在；断言同 `operationId` 跨 `model_profile`/`model_provider` 冲突检测、`approval_action` 经 `receipt->>'proposalId'` 反查提案、以及 `pruneExpired()` 保留 100 天内的 `memory` 与全部 `approval_action`、清理超过 30 天的 `embedding_settings`/`execution_settings` 与超过 1 天的 `model_catalog_cursor`。
- [ ] **Step 2: 编写 `V5__agent_idempotency_operations.sql`**
  - 创建 `agent_idempotency_operations` 与索引；
  - 从 9 张旧表用 `INSERT INTO ... SELECT ... WHERE EXISTS (SELECT 1 FROM identity_accounts a WHERE a.id = owner_id)` 无损迁移全量历史回执（`agent_operations` 映射 `scope='approval_action'`, `fingerprint=action||':'||digest`, `receipt=jsonb_build_object('proposalId', proposal_id)`；`conversation_model` 用 `scope_key=conversation_id`；`tool_service` 用 `scope_key=provider`）；
  - `DROP TABLE` 全部 9 张旧 `*_operations` 表。
- [ ] **Step 3: 重构 8 个 MyBatis Mapper 并接入 `AgentIdempotencyMaintenance` TTL 清理**
  - 将上述 8 个 Mapper 的全部操作读写语句切到 `agent_idempotency_operations`（保持原 Store 接口与签名零变化，参数空值显式 `CAST`）；
  - 更新直接查询旧表名的集成测试与 Python 脚本断言；
  - 在 `MemoryReviewWorker` 每分钟维护周期调用 `AgentIdempotencyMaintenance.pruneExpired()`。
- [ ] **Step 4: 验证单测、架构门禁与真实 PG 集成测试**
  - Run: `(cd backend && ./mvnw spotless:apply -pl agent,backend-app -am install -DskipITs)`
  - Run: 用隔离 `pgvector/pgvector:0.8.2-pg17` + `redis:7.4.2-alpine` 跑 `AgentIdempotencyOperationsIT,AgentPersistenceAcceptanceIT,AgentToolServiceSettingsAcceptanceIT,ModelProfilesPersistenceTest,AgentHybridMemoryAcceptanceIT,OpenApiContractTest,MigrationBaselineContractTest`
  - Expected: 全部 PASS，Checkstyle / Spotless / ArchUnit 0 违规。
- [ ] **Step 5: Commit**
  - `git commit -m "refactor(agent): 合并 9 张幂等操作表为统一 KV 表并增加分作用域 TTL 清理（V5）"`

---

### Task 2: 批次 2（`V6`）— `agent` 账号级受控 KV 配置 7 合 1（`-6 张表`）

**Files:**
- Create: `backend/backend-app/src/main/resources/db/migration/V6__agent_account_settings_kv.sql`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/settings/AgentAccountSettingsMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/approval/ApprovalSettingsMapper.java`（及 `MybatisApprovalSettingsStore`）
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/ExecutionPolicyMapper.java`（及 `MybatisExecutionPolicyStore`）
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/memory/PersonalMemoryMapper.java`, `EpisodeMemoryMapper.java`, `PreferenceReviewMapper.java`, `MemoryReviewMapper.java`, `MemoryReviewQueue.java`
- Delete: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/memory/MemoryReviewBackfill.java`（及移除 `MemoryReviewWorker` 中的 `queue.backfill()` 调用与对应已废弃回填单测）
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/embedding/EmbeddingSettingsMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/model/ModelProfileMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/skill/AgentSkillMapper.java`（及 `MybatisAgentSkillStore`）
- Modify: `backend/backend-app/src/test/java/com/donts/backend/bootstrap/MigrationBaselineContractTest.java`
- Modify: `backend/backend-app/src/test/java/com/donts/backend/integration/AgentEpisodeMemoryAcceptanceIT.java`, `AgentMemoryReviewQueueAcceptanceIT.java`, `AgentSkillsIT.java`, `MaintenanceIT.java`, `ModelProfilesPersistenceTest.java`
- Test: `backend/backend-app/src/test/java/com/donts/backend/integration/AgentAccountSettingsKvIT.java`

**Interfaces:**
- Consumes: Task 1 的 `agent_idempotency_operations`。
- Produces:
  - 表 `public.agent_account_settings(owner_id, setting_type, value jsonb, revision, updated_at)`，PK `(owner_id, setting_type)`，`CHECK (revision >= 0)`，部分索引 `agent_account_settings_embedding_enabled_idx`。
  - 更新后的视图 `public.agent_memory_review_sources`（读取 `agent_account_settings WHERE setting_type = 'memory'`）。

- [ ] **Step 1: 编写迁移契约与 KV 配置集成测试（先红）**
  - 更新 `MigrationBaselineContractTest` 期望包含 `V6__agent_account_settings_kv.sql`。
  - 新增 `AgentAccountSettingsKvIT`：断言 7 张旧表均已移除；断言 `approval`/`execution`/`model_catalog` 保持 `revision = 0` 初始契约、`memory`/`embedding` 保持 `revision = 1` 契约、各 `setting_type` 乐观锁完全隔离不互相冲突、`agent_memory_review_sources` 视图可正常查出待复核消息、`embedding` 部分索引可列出启用账号与阻断服务商归档、`skill_preferences` 内置技能禁用开关正常持久与读取。
- [ ] **Step 2: 编写 `V6__agent_account_settings_kv.sql`**
  - 创建 `agent_account_settings` 与部分索引；
  - 无损迁入 6 张配置表全部行（`agent_skill_preferences` 按 `owner_id` 聚合为 `{"overrides": {skill_id: enabled, ...}}`；`agent_approval_settings` 带 `EXISTS (identity_accounts)` 守卫）；
  - **先** `CREATE OR REPLACE VIEW public.agent_memory_review_sources` 改用 `agent_account_settings (setting_type = 'memory')`；
  - **再** `DROP TABLE` 全部 7 张旧表（含 `agent_memory_review_backfill`）。
- [ ] **Step 3: 将 6 组设置 Mapper/Store 切至 `agent_account_settings` 并移除一次性历史回填**
  - 所有 JSONB 值经强类型 Java `record` + `JsonUtils` 编解码（不裸传 `Map`）；
  - 更新 `MaintenanceIT`（断言 `agent_account_settings` 存在）及其他直接查旧表的集成测试。
- [ ] **Step 4: 运行全量后端单测、架构门禁与受影响隔离 IT**
  - Run: `(cd backend && ./mvnw spotless:apply -pl agent,backend-app -am install -DskipITs)`
  - Run: 用隔离 `pgvector/pgvector:0.8.2-pg17` + `redis:7.4.2-alpine` 跑 `AgentAccountSettingsKvIT,AgentEpisodeMemoryAcceptanceIT,AgentHybridMemoryAcceptanceIT,AgentMemoryReviewQueueAcceptanceIT,AgentExecutionPolicyAcceptanceIT,AgentSkillsIT,ModelProfilesPersistenceTest,MaintenanceIT`
  - Expected: 全部 PASS，0 违规。
- [ ] **Step 5: Commit**
  - `git commit -m "refactor(agent): 将 6 张账号设置表整合为受控 KV 表并移除历史回填表（V6）"`

---

### Task 3: 批次 3（`V7`）— 模型目录版本合并、游标收口、会话属性与 MCP OAuth（`-5 张表`）

**Files:**
- Create: `backend/backend-app/src/main/resources/db/migration/V7__agent_model_conversation_oauth_consolidation.sql`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/model/ModelProfileMapper.java`（及 `MybatisModelProfileStore`）
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/model/TaskModelSelectionMapper.java`（及 `MybatisTaskModelSelectionStore`）
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskBudgetMapper.java`（及 `MybatisTaskBudgetStore`）
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/mcp/McpMapper.java`（及 `MybatisMcpStore`）
- Modify: `backend/backend-app/src/test/java/com/donts/backend/bootstrap/MigrationBaselineContractTest.java`
- Modify: `backend/backend-app/src/test/java/com/donts/backend/integration/AgentExecutionPolicyAcceptanceIT.java`, `AgentMemoryReviewQueueAcceptanceIT.java`, `AgentModelSwitchingAcceptanceIT.java`, `ConversationReasoningEffortAndCacheIT.java`, `ModelProfilesPersistenceTest.java`, `WorkspaceActivityIT.java`
- Modify: `backend/scripts/acceptance/agent/model_settings.py`, `backend/scripts/test_agent.py`
- Test: `backend/backend-app/src/test/java/com/donts/backend/integration/AgentModelAndOAuthConsolidationIT.java`

**Interfaces:**
- Consumes: Task 1 的 `agent_idempotency_operations`（`scope = 'model_catalog_cursor'`）。
- Produces:
  - 合并后的 `agent_model_profile_versions`（主键 `version_id`，`UNIQUE (version_id, owner_id)`，`profile_id` 可空，`agent_model_profiles.current_version_id` 设为 `DEFERRABLE INITIALLY DEFERRED`）。
  - `agent_conversations.attributes jsonb NOT NULL DEFAULT '{}'::jsonb` + `model_selection_revision bigint NOT NULL DEFAULT 1`。
  - 合并后的 `agent_model_calls`（`request_id PK`，`binding` / `reserved_output` 等均可空支持两阶段 Upsert）。
  - `agent_mcp_connections.oauth_state_hash varchar(128)`（部分唯一索引）+ `oauth_state jsonb`。
  - 重建后的视图 `agent_memory_reviews_waiting_for_model` 与 `agent_workspace_model_requests`（`WHERE binding IS NOT NULL AND reserved_output IS NOT NULL`）。

- [ ] **Step 1: 编写迁移契约与集成测试（先红）**
  - 更新 `MigrationBaselineContractTest` 期望包含 `V7__agent_model_conversation_oauth_consolidation.sql`。
  - 新增 `AgentModelAndOAuthConsolidationIT`：覆盖① 5 张旧表已移除；② 模型配置创建/修改/归档与循环外键延迟提交 + 孤儿历史配置版本无损保留；③ UUID 分页游标经 `agent_idempotency_operations` 正常分页、`REVISION_CONFLICT` 与 30 分钟过期；④ 会话模型选型读写与冲突锁；⑤ `agent_model_calls` 既支持两阶段（binding + reserve + settle）又支持直连模型仅 reserve，且 `agent_workspace_model_requests` / `agent_memory_reviews_waiting_for_model` 精确过滤未绑定行；⑥ MCP OAuth 发起/一次性消费/并发 refresh 互斥。
- [ ] **Step 2: 编写 `V7__agent_model_conversation_oauth_consolidation.sql`**
  - 扩展/重建 `agent_model_profile_versions`（`LEFT JOIN` 迁入 `agent_model_configuration_versions`，调整 `agent_model_profiles` 外键为 `DEFERRABLE INITIALLY DEFERRED`）；
  - 迁移未过期的 `agent_model_catalog_cursors` 至 `agent_idempotency_operations (scope = 'model_catalog_cursor')`；
  - 扩展 `agent_conversations` 迁入 `agent_conversation_model_selections`；
  - 创建 `agent_model_calls` 并通过 `FULL OUTER JOIN`（按 `request_id = operation_id`）无损合并 `agent_model_request_bindings` 与 `agent_model_reservations`；
  - 扩展 `agent_mcp_connections` 迁入最新未过期 `agent_mcp_oauth_states`；
  - **先** `CREATE OR REPLACE VIEW` 重建 `agent_memory_reviews_waiting_for_model` 与 `agent_workspace_model_requests`；
  - **再** `DROP TABLE` 5 张旧表。
- [ ] **Step 3: 适配 5 个 Mapper/Store 与受影响集成测试/脚本**
  - 确保 `OpenApiContractTest` 100% 不变通过（`cursor`/`nextCursor` 仍是 UUID）。
- [ ] **Step 4: 运行全量单测、架构门禁与受影响隔离 IT**
  - Run: `(cd backend && ./mvnw spotless:apply -pl agent,backend-app -am install -DskipITs)`
  - Run: 用隔离 `pgvector` + `redis` 容器跑 `AgentModelAndOAuthConsolidationIT,AgentModelSwitchingAcceptanceIT,ConversationReasoningEffortAndCacheIT,ModelProfilesPersistenceTest,AgentExecutionPolicyAcceptanceIT,AgentMemoryReviewQueueAcceptanceIT,WorkspaceActivityIT,OpenApiContractTest`（以及全部 MCP IT）
  - Expected: 全部 PASS，0 违规。
- [ ] **Step 5: Commit**
  - `git commit -m "refactor(agent): 整合模型版本、目录游标、会话选型、模型调用与 MCP OAuth 表（V7）"`

---

### Task 4: 批次 4（`V8`）— 任务属性收口、轮次合并与统一 `agent_tool_calls`（`-10 张表`）

**Files:**
- Create: `backend/backend-app/src/main/resources/db/migration/V8__agent_task_attributes_and_tool_calls.sql`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/AgentToolCallMapper.java`（如拆分保持每个 Mapper <= 600 行）
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskMapper.java`, `CapabilityMapper.java`, `ExecutionPolicyMapper.java`, `TaskBudgetMapper.java`, `ConversationWorkingSetMapper.java`, `DelegatedTaskMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/sandbox/SandboxMapper.java`, `SandboxCommandMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/schedule/ScheduleMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/mcp/McpMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/serviceconfig/ToolServiceSettingsMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/capture/CaptureGrantMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/conversation/ConversationForkStatements.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/memory/PersonalMemoryMapper.java`
- Modify: `backend/backend-app/src/test/java/com/donts/backend/bootstrap/MigrationBaselineContractTest.java`
- Modify: `backend/backend-app/src/test/java/com/donts/backend/integration/AgentApprovalModeIT.java`, `AgentExecutionPolicyAcceptanceIT.java`, `AgentMemoryReviewQueueAcceptanceIT.java`, `AgentPersistenceAcceptanceIT.java`, `AgentScheduleAcceptanceIT.java`, `AgentSkillsIT.java`, `AgentUxMigrationIT.java`, `UnifiedAgentIT.java`
- Modify: `backend/scripts/acceptance/agent/sandbox.py`, `backend/scripts/test_agent.py`
- Test: `backend/backend-app/src/test/java/com/donts/backend/integration/AgentTaskAndToolCallsConsolidationIT.java`

**Interfaces:**
- Produces:
  - `agent_tasks.attributes jsonb NOT NULL DEFAULT '{}'::jsonb`（结构化 key：`capabilities`、`executionPolicies`（按 `budgetEpoch` 字符串分键）、`sandbox`、`toolServices`）+ `schedule_id varchar(36) REFERENCES agent_schedules(id)` + `scheduled_for timestamptz`（部分唯一索引 `(schedule_id, scheduled_for) WHERE schedule_id IS NOT NULL`）。
  - 升级后的 `public.agent_budget_limit(task, metric)` 函数与 `public.agent_memory_review_sources` 视图（`t.schedule_id IS NULL`）。
  - 表 `public.agent_task_revisions(task_id, goal_revision, owner_id, context_snapshot jsonb, result_kind, result_body, completion_check jsonb, created_at, updated_at)`。
  - 表 `public.agent_tool_calls`（`call_id varchar(200)`, `tool_name varchar(200)`, 部分唯一索引 `UNIQUE (task_id, goal_revision, call_kind, call_id) WHERE call_kind <> 'tool_attempt'`）。
  - 保留 `agent_task_mcp_business_access` 不变。

- [ ] **Step 1: 编写迁移契约与集成测试（先红）**
  - 更新 `MigrationBaselineContractTest` 期望包含 `V8__agent_task_attributes_and_tool_calls.sql`。
  - 新增 `AgentTaskAndToolCallsConsolidationIT`：断言 10 张旧表均已移除、`agent_task_mcp_business_access` 保留；断言 `agent_budget_limit(task, 'model'|'tools'|'millis')` 在无策略、多 `budget_epoch`、沙箱激活与非法 metric（`22023`）下均与旧行为一致；断言 `agent_tool_calls` 允许 `tool_attempt` 同 `call_id` 多次追加且对其余 4 类（含 200 字符长 `call_id`）严格 `ON CONFLICT` 幂等；断言 `agent_task_revisions` 与 `agent_memory_review_sources` 正常运作。
- [ ] **Step 2: 编写 `V8__agent_task_attributes_and_tool_calls.sql`**
  - 扩展 `agent_tasks`，用原子 `jsonb_build_object` 迁入 4 张任务快照表与 `agent_schedule_occurrences`（按 `budget_epoch` 聚合 `executionPolicies`）；
  - 创建 `agent_task_revisions` 并 `FULL OUTER JOIN` 迁入 `agent_task_context_snapshots` 与 `agent_task_results`；
  - 创建 `agent_tool_calls` 与部分唯一索引并迁入 5 张工具调用表全部记录；
  - **先** `CREATE OR REPLACE FUNCTION public.agent_budget_limit(...)` 与 `CREATE OR REPLACE VIEW public.agent_memory_review_sources`；
  - **再** `DROP TABLE` 10 张旧表。
- [ ] **Step 3: 适配 14 个 Mapper/Store 及测试/脚本**
  - 更新 `agent_tasks.attributes` 的 JSONB 写入统一使用 `jsonb_set` / 独立 key 合并（配合行锁避免不同子 key 读-改-写丢更新）。
- [ ] **Step 4: 运行全量单测、架构门禁与受影响隔离 IT**
  - Run: `(cd backend && ./mvnw spotless:apply -pl agent,backend-app -am install -DskipITs)`
  - Run: 用隔离 `pgvector` + `redis` 容器跑 `AgentTaskAndToolCallsConsolidationIT,AgentExecutionPolicyAcceptanceIT,AgentPersistenceAcceptanceIT,AgentScheduleAcceptanceIT,AgentSkillsIT,AgentApprovalModeIT,AgentCapabilityStoreIT,SandboxPersistenceTest,SandboxSafetyPersistenceTest,AgentMemoryReviewQueueAcceptanceIT,UnifiedAgentIT`
  - Expected: 全部 PASS，0 违规。
- [ ] **Step 5: Commit**
  - `git commit -m "refactor(agent): 收回任务旁路快照并合并轮次与 5 张工具调用表（V8）"`

---

### Task 5: 批次 5（`V9`）— 流式输出、长期记忆观察与委派子步骤收口（`-4 张表`）

**Files:**
- Create: `backend/backend-app/src/main/resources/db/migration/V9__agent_stream_memory_delegation_consolidation.sql`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskStreamMapper.java`（及 `MybatisTaskStreamStore` / `TaskStream` 存储实现）
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/memory/PersonalMemoryMapper.java`, `MybatisPersonalMemoryStore.java`, `PreferenceReviewMapper.java`, `MemoryReviewMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/embedding/MemoryEmbeddingMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/memory/HybridMemorySearchMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/DelegatedTaskMapper.java`（及 `MybatisDelegatedTaskStore`）
- Modify: `backend/backend-app/src/test/java/com/donts/backend/bootstrap/MigrationBaselineContractTest.java`
- Modify: `backend/backend-app/src/test/java/com/donts/backend/integration/AgentPersistenceAcceptanceIT.java`, `AgentStreamPerformanceIT.java`
- Modify: `backend/scripts/acceptance/agent/memory_consolidation.py`, `backend/scripts/agent_performance_acceptance.py`, `backend/scripts/tests/test_agent_performance.py`
- Test: `backend/backend-app/src/test/java/com/donts/backend/integration/AgentStreamAndMemoryConsolidationIT.java`

**Interfaces:**
- Consumes: Task 1 的 `agent_idempotency_operations`（`scope = 'stream_batch'`）。
- Produces:
  - `agent_runs.last_stream_ordinal bigint NOT NULL DEFAULT 0`；移除 `agent_stream_segments` 与 `agent_stream_batches`。
  - `agent_memories` 新增 `status varchar(16) NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','revoked'))`、`assertion_hash`、`source_message_id`、`quote_start`、`quote_length`，保留 `(owner_id, preference_key) WHERE status = 'active'` 与 `WHERE status = 'pending'` 两个部分唯一索引，`source_task_id` / `source_message_id` 统一 `ON DELETE SET NULL`。
  - `agent_delegated_tasks.steps jsonb NOT NULL DEFAULT '[]'::jsonb`。

- [ ] **Step 1: 编写迁移契约与集成测试（先红）**
  - 更新 `MigrationBaselineContractTest` 期望包含 `V9__agent_stream_memory_delegation_consolidation.sql`。
  - 新增 `AgentStreamAndMemoryConsolidationIT`：覆盖① 4 张旧表已移除；② 流式消息批量写入、重复 `batchId` 幂等跳过、`previousStreamOrdinal` 单调递增；③ 记忆观察 `OBSERVE`（`status='pending'`，同 `preference_key` 覆盖 Upsert）→ 跨任务 `CONFIRM` 晋升 `active` → `revoked` 撤销 + `ON DELETE SET NULL` 保护已转正记忆不被删任务误删 + 向量索引仅计入 `status='active'`；④ 委派子任务步骤 JSONB 追加与按顺序读取。
- [ ] **Step 2: 编写 `V9__agent_stream_memory_delegation_consolidation.sql`**
  - 扩展 `agent_runs` 回填 `last_stream_ordinal`，将 `agent_stream_batches` 迁入 `agent_idempotency_operations (scope = 'stream_batch')`；
  - 扩展 `agent_memories`、调整 `agent_memories_active_topic_check` 与部分唯一索引、修正外键为 `ON DELETE SET NULL`，迁入 `agent_preference_observations`（`status = 'pending'`，`COALESCE(assertion, '')`）；
  - 扩展 `agent_delegated_tasks.steps jsonb` 按 `step_no` 聚合迁入 `agent_delegated_task_steps`；
  - `DROP TABLE` 4 张旧表。
- [ ] **Step 3: 适配流式、记忆、向量索引与委派 Mapper/Store 及测试/脚本**
  - 同步更新 `MemoryEmbeddingMapper` 与 `HybridMemorySearchMapper` 显式过滤 `m.status = 'active' AND m.revoked_at IS NULL`；
  - 同步更新 `agent_performance_acceptance.py` 与 `test_agent_performance.py`（检查 `python3 -m pytest` 或对应脚本测试）。
- [ ] **Step 4: 运行全量单测、架构门禁与受影响隔离 IT**
  - Run: `(cd backend && ./mvnw spotless:apply -pl agent,backend-app -am install -DskipITs)`
  - Run: 用隔离 `pgvector` + `redis` 容器跑 `AgentStreamAndMemoryConsolidationIT,AgentStreamingStoreIT,AgentStreamPerformanceIT,AgentHybridMemoryAcceptanceIT,AgentMemoryReviewQueueAcceptanceIT,AgentPersistenceAcceptanceIT`（及委派子代理 IT）
  - Expected: 全部 PASS，0 违规。
- [ ] **Step 5: Commit**
  - `git commit -m "refactor(agent): 收口流式表、长期记忆观察与委派子步骤表（V9）"`

---

### Task 6: 批次 6（`V10`）— 非 Agent 模块内部收口（`identity` / `knowledge`，`-5 张表`）

**Files:**
- Create: `backend/backend-app/src/main/resources/db/migration/V10__identity_and_knowledge_consolidation.sql`
- Create: `backend/knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/operation/KnowledgeOperationMapper.java`
- Create: `backend/knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/operation/KnowledgeOperationCleanup.java`
- Modify: `backend/identity/src/main/java/com/donts/backend/identity/infrastructure/persistence/preferences/PreferencesMapper.java`（及对应 Store）
- Modify: `backend/knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/navigationstate/NavigationStateMapper.java`（及对应 Navigation/Trash Mapper 核对）
- Modify: `backend/knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/history/HistoryMapper.java`
- Modify: `backend/knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/creation/CreationMapper.java`
- Modify: `backend/knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/contentedit/ContentEditMapper.java`
- Modify: `backend/knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/exchange/persistence/ImportMapper.java`
- Modify: `backend/backend-app/src/test/java/com/donts/backend/bootstrap/ArchitectureTest.java`（移除已删除的 `settings_preferences` 特例，确保全模块边界通过）
- Modify: `backend/backend-app/src/test/java/com/donts/backend/bootstrap/MigrationBaselineContractTest.java`
- Modify: `backend/backend-app/src/test/java/com/donts/backend/integration/ContentOperationsIT.java`, `DocumentCreationIT.java`, `NavigationPreferencesIT.java`, `UnifiedAgentIT.java`
- Test: `backend/backend-app/src/test/java/com/donts/backend/integration/NonAgentSchemaConsolidationIT.java`

**Interfaces:**
- Produces:
  - `identity_accounts.preferences jsonb NOT NULL DEFAULT '{}'::jsonb`（强类型解码为既有偏好 DTO）。
  - `knowledge_document_navigation` 新增 `favorited_at`, `visited_at`（保留 `UNIQUE NULLS NOT DISTINCT (owner_id, parent_id, "position") DEFERRABLE INITIALLY DEFERRED`）。
  - `knowledge_document_versions` 新增 `checkpoint_summary text`, `checkpoint_created_at timestamptz`。
  - `knowledge_operations(owner_id, scope, scope_key, operation_id, request_hash, digest, document_id, receipt jsonb, created_at)`，含部分唯一索引 `UNIQUE (document_id) WHERE scope = 'document_create' AND document_id IS NOT NULL`，及 `knowledge` 模块内受 `backend.knowledge.cleanup-enabled`（默认 `true`）控制的 30 天 TTL 清理（排除 `uploading` 状态的导入作业）。
  - 保留 `asset_ephemeral_expirations` 与全部 8 个视图完全兼容。

- [ ] **Step 1: 编写迁移契约与集成测试（先红）**
  - 更新 `MigrationBaselineContractTest` 期望包含 `V10__identity_and_knowledge_consolidation.sql`。
  - 新增 `NonAgentSchemaConsolidationIT`：断言 5 张旧表均已移除、全库总表数精确等于 **81**、`asset_ephemeral_expirations` 与 `knowledge_document_navigation` 均保留；断言账号偏好读写、收藏/访问时间与目录拖拽排序（`DEFERRABLE`）、版本里程碑摘要读写、`knowledge_operations` 三种作用域幂等与 `pruneExpired()` 跳过 `uploading` 记录、全部 8 个视图均可查。
- [ ] **Step 2: 编写 `V10__identity_and_knowledge_consolidation.sql`**
  - 扩展 `identity_accounts`、`knowledge_document_navigation`、`knowledge_document_versions`，创建 `knowledge_operations` 及索引；
  - 无损迁入 5 张旧表数据（历史无 `created_at` 行填 `clock_timestamp()`）；
  - 核查并按需重建 `knowledge_workspace_activity` / `knowledge_workspace_unnamed_titles`；
  - `DROP TABLE` 5 张旧表。
- [ ] **Step 3: 适配 `identity` 与 `knowledge` 的 6 个 Mapper、新增 `KnowledgeOperationCleanup` 并更新测试**
  - 严格遵守 `ArchitectureTest.sqlMappersMustOnlyReferenceOwnModuleTables`。
- [ ] **Step 4: 运行全模块单测、架构门禁与隔离 IT**
  - Run: `(cd backend && ./mvnw spotless:apply install -DskipITs)`
  - Run: 用隔离 `pgvector` + `redis` 容器跑 `NonAgentSchemaConsolidationIT,NavigationPreferencesIT,DocumentCreationIT,ContentOperationsIT,DocumentAuthoringAndSkillPersistenceIT,UnifiedAgentIT,MaintenanceIT,OpenApiContractTest,ArchitectureTest`
  - Expected: 全部 PASS，全库表数 = 81，0 违规。
- [ ] **Step 5: Commit**
  - `git commit -m "refactor(knowledge): 收口账号偏好、导航状态、检查点与知识库幂等表（V10）"`

---

### Task 7: 阶段 2（选项 1b）— 压回干净单文件 `V1__initial_schema.sql`、生产无损切库脚本、`ProdCutoverParityIT` 与文档同步

**Files:**
- Create: `backend/backend-app/src/test/resources/db/pre-cutover-v4/`（保存当前生产 `V1`–`V4` 119 表基线夹具，供 `ProdCutoverParityIT` 回归实测）
- Replace: `backend/backend-app/src/main/resources/db/migration/V1__initial_schema.sql`（导出自全新 `pgvector/pgvector:0.8.2-pg17` 跑完 `V1`–`V10` 的规范化 81 表基线，保留条件 `CREATE EXTENSION vector` 块）
- Delete: `backend/backend-app/src/main/resources/db/migration/V2__conversation_reference_handles.sql` .. `V10__identity_and_knowledge_consolidation.sql`
- Create: `backend/scripts/prod_cutover_v4_schema_consolidation.sql`（原子事务将现网 `V1`–`V4` 119 表 100% 无损切换为新 `V1` 81 表，并更新 `flyway_schema_history` 至新 `V1` 校验和）
- Modify: `backend/backend-app/src/test/java/com/donts/backend/bootstrap/MigrationBaselineContractTest.java`（断言当前仅 1 个 `V1__initial_schema.sql` 且含 81 表）
- Modify: `backend/backend-app/src/test/java/com/donts/backend/app/db/ProdCutoverParityIT.java`（灌入覆盖全部业务与 Agent/向量数据的模拟现网数据 → 执行 `prod_cutover_v4_schema_consolidation.sql` → 与全新空库跑新 `V1` 做全量 Schema 等价比对 + 校验全部行数据无损 + 启动 Spring Boot Flyway 校验通过）
- Modify: `backend/AGENTS.md`, `docs/operations.md`, `docs/architecture.md`, `docs/designs/agent-layered-memory.md`, `backend/docs/operations.md`

**Interfaces:**
- Consumes: Task 1–6 完成的 `V1`–`V10` 全部迁移与持久层代码。
- Produces: 单文件 81 表新基线 `V1__initial_schema.sql`、经 `ProdCutoverParityIT` 全量等价验证的生产原子切库脚本 `prod_cutover_v4_schema_consolidation.sql`、以及同步更新的架构与运维文档。

- [ ] **Step 1: 归档现网 `V1`–`V4` 夹具并从隔离 `pgvector/pgvector:0.8.2-pg17` 导出规范化单文件 `V1__initial_schema.sql`**
  - 先将当前 `V1`–`V4` 复制到 `backend/backend-app/src/test/resources/db/pre-cutover-v4/`；
  - 在隔离 `pgvector/pgvector:0.8.2-pg17` 容器中执行 `V1`–`V10`，导出规范化 DDL（确保顶部保留条件 `CREATE EXTENSION vector` 守卫与 `CREATE EXTENSION IF NOT EXISTS pg_trgm`，移除 `pg_dump` 特定 `SET` / `OWNER` 噪音，校验正好 81 张表 + 8 个视图 + `agent_budget_limit` + 全部触发器与部分 `halfvec` HNSW 索引）；
  - 替换 `V1__initial_schema.sql` 并删除 `V2`–`V10`。
- [ ] **Step 2: 编写 `backend/scripts/prod_cutover_v4_schema_consolidation.sql` 并更新 `ProdCutoverParityIT` 与 `MigrationBaselineContractTest`**
  - `prod_cutover_v4_schema_consolidation.sql` 按与 `V5`–`V10` 等价的单事务无损步骤转换全部 119 表 → 81 表（**不清空任何业务表或 Agent 记忆/向量/任务数据**），并在末尾更新 `flyway_schema_history` 记录匹配新 `V1__initial_schema.sql` 的 Flyway checksum（与旧 `prod_cutover_v3_harness.sql` 对照格式，保留历史脚本或明确注释标注适用范围）；
  - `ProdCutoverParityIT` 实测：**① 100% Schema 等价**（表、列、数据类型、可空、默认值、主键、唯一/外键/检查约束、索引、视图、触发器、函数与新空库 `V1` 完全一致）；**② 100% 数据无损**（文档、版本、块、附件、收集、发布、账号偏好、服务商/模型版本、工具服务、技能、记忆、3072 维向量、会话、任务、MCP 连接全部核对）；**③ 真实 Flyway 校验通过**。
- [ ] **Step 3: 同步更新 5 份架构与运维文档**
  - 更新 `backend/AGENTS.md`（记录本次 81 表新 V1 基线归并与受控 KV 规范）、`docs/operations.md`、`docs/architecture.md`、`docs/designs/agent-layered-memory.md`、`backend/docs/operations.md`，核对所有 Markdown 相对路径链接。
- [ ] **Step 4: 全仓库终验（不推送！）**
  - Run: `(cd backend && ./mvnw spotless:check checkstyle:check test)`
  - Run: 隔离 `pgvector/pgvector:0.8.2-pg17` + `redis:7.4.2-alpine` 跑全量核心 IT：`ProdCutoverParityIT,MaintenanceIT,ContainerStartupIT,AgentHybridMemoryAcceptanceIT,AgentEpisodeMemoryAcceptanceIT,AgentPersistenceAcceptanceIT,AgentMemoryReviewQueueAcceptanceIT,AgentExecutionPolicyAcceptanceIT,AgentModelSwitchingAcceptanceIT,AgentStreamingStoreIT,AgentSkillsIT,WorkspaceActivityIT,NavigationPreferencesIT,DocumentCreationIT,ContentOperationsIT`
  - Run: `corepack pnpm check:file-length && git diff --check`
  - Expected: 全部绿灯，0 违规，全库 81 表，`ProdCutoverParityIT` 100% 等价与无损通过。
- [ ] **Step 5: Commit（留在本地分支，暂停等待生产切库授权）**
  - `git commit -m "refactor(backend): 归并 81 表新 V1 基线并提供生产无损切库脚本与文档"`
  - **停止点**：向用户汇报全量验收结果、提供精确生产停写冷备切库执行步骤，待用户明确批准后再执行生产切库、合并 `main` 并推送部署。
