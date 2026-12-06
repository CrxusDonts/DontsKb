# DontsKb 数据库 Schema 深度整合设计（方案 C：119 → 81 张表）

日期：2026-12-06
状态：待最终确认（已通过 Builder 约束/视图/契约核查并修正）
适用范围：DontsKb 后端持久化模块（`agent`、`knowledge`、`identity`、`backend-app` 迁移与运维切库脚本）

---

## 1. 背景、意图与核心指导思想

截至 `V4__memory_hybrid_embeddings.sql`，生产数据库 `public` schema 共存在 **119 张表**（非 Agent 的 6 个业务域合计 40 张，单一 `agent` 模块独占 **79 张**，占 66.4%）。全库 0 张死表，但长期增量演进积累了严重的同构小表碎片化：

- 相同结构的幂等操作回执表在 `agent` 内复制了 **9 张**，在 `knowledge` 内复制了 **3 张**；
- 1 账号 1 行的配置小表拆成 **6 张**，另有 1 张已完成使命的一次性历史回填进度表；
- `agent_tasks`、`agent_conversations`、`knowledge_documents` 等主实体旁挂了十余张 1:1 旁路属性/快照表；
- 5 张工具调用去重表和纯写不读的 `agent_stream_segments` 重复建模。

### 核心指导思想：受控 KV（`type + jsonb value`）与强结构实体分离

1. **受控 KV 承接可扩展配置、回执与附着属性**：
   - 账号级设置、幂等操作回执、短命分页游标、会话/任务的可扩展属性与启动期冻结快照，统一采用 **`(owner_id, type/scope) → value jsonb`**（或主表上的 `attributes jsonb`）模式；
   - 新增配置项或对话/任务属性从此无需再建新表或反复 `ALTER TABLE`，从制度上遏制表数量再次膨胀；
   - **Java 侧保持强类型**：数据库存 `type + jsonb`，进入 Java 应用/领域层一律经 `JsonUtils` 编解码为具名强类型 `record`（禁止业务层透传裸 `Map<String, Object>`）。
2. **主实体、并发写关联、索引与强外键级联保持结构化关系表**：
   - 需要 B-Tree / `pg_trgm` / `pgvector` HNSW 索引、可延迟同级唯一约束（`DEFERRABLE`）、对象存储删除前预占幂等、运行期 1:N 频繁 SQL Join 或不可变加密版本审计的表，保持独立强类型关系表，**不为了凑减表数字引入脆弱补丁**。
3. **严守模块化单体边界（ArchUnit 铁律）**：
   - 遵守 [ArchitectureTest.java](../../../backend/backend-app/src/test/java/com/donts/backend/bootstrap/ArchitectureTest.java) 的 `sqlMappersMustOnlyReferenceOwnModuleTables` 规则：所有表整合**严格发生在各自业务模块内部**，绝不跨模块共享物理表或跨模块清理数据。

### 目标、非目标与反目标

- **目标**：
  1. 全库物理表从 **119 张精简至 81 张**（净减 **38 张**，降幅 31.9%；其中 `agent` 从 79 → **46 张**，非 Agent 从 40 → **35 张**）。
  2. 为 `agent_idempotency_operations` 和 `knowledge_operations` 建立分作用域 TTL 清理机制，解决旧幂等表只增不减的问题。
  3. 公开 HTTP 契约（`/api/v1/**`、`openapi.yaml`、`@dontskb/api-client`、Web、Flutter、CLI）**100% 保持兼容、零破坏性变更**。
  4. 生产库全部既有用户业务数据与 Agent 配置/记忆/向量/历史任务 **100% 无损保留**。
  5. 先以 6 批增量迁移（`V5`–`V10`）逐步完成改造与全量验收，最后再执行一次授权停写切库，将迁移链归并为干净单文件 `V1__initial_schema.sql`。
- **非目标**：
  - 本次不修改前端 UI、OpenAPI 响应字段语义或业务逻辑行为（仅内部持久层重构）。
  - 本次不改造 `capture`（8 张）、`publishing`（7 张）及 `asset`（6 张，含 `asset_ephemeral_expirations` 预占安全表）。
  - 本次不合并 `agent_memory_embeddings` 与 `agent_episode_embeddings`（各自独立外键级联与部分 `halfvec` HNSW 索引），保留 `knowledge_document_navigation`（保留 `DEFERRABLE` 同级顺序唯一约束，仅将 `navigation_state` 并入它）与 `agent_task_mcp_business_access`（1:N 运行期增量授权表，避免放大 `agent_tasks` 行锁竞争）。
- **反目标（绝不能发生）**：
  - 绝不丢失或损坏生产库任意一条既有数据（41 篇文档、126 个版本、476 个附件、11 条收集、8 篇发布文章、4 个模型服务商加密版本、9 个模型配置、3 个外部工具服务、个人技能、个人记忆与 3072 维向量、8 个历史任务）。
  - 绝不使用 `TRUNCATE ... CASCADE` 或无冷备切库。
  - 绝不削弱乐观锁（含 `0` 起步版本号语义）、租约隔离（`fencing`）、幂等冲突检测（`OPERATION_CONFLICT`）或私有资源归属校验。

---

## 2. 方案比选（Approaches）

| 方案 | 范围与迁移路径 | 表数变化 | 优点 | 代价与取舍 | 结论 |
| --- | --- | --- | --- | --- | --- |
| **方案 A（轻量止血）** | 仅合并 `agent` 幂等表与账号设置表，增量迁移 | 119 → 105（-14） | 改动最小、风险最低 | 任务旁路表、工具调用重复表、模型双版本表、纯写流式表依然遗留 | 淘汰 |
| **方案 B（中度清理）** | 方案 A + 任务旁路表与部分模型表，增量迁移 | 119 → 96（-23） | 中等改动 | 仍有重复工具调用表、纯写流式表、非 Agent 附表及多文件迁移链 | 淘汰 |
| **方案 C · 1b + 2a + KV（选定）** | 严格在模块内实施 6 批深度整合（`agent` -33 + 非 Agent -5），以受控 KV 收口配置/回执/属性，并主动保留 3 张高约束关系表以零妥协守住 OpenAPI、S3 删除安全与延迟唯一约束；先走 `V5`–`V10` 增量全量验证，最后一次性停写切库压回单文件 `V1__initial_schema.sql` | **119 → 81（-38）** | 彻底清理同构碎片、立住 KV 长期规范、零 OpenAPI 破坏、零安全降级、`db/migration/` 重新单文件化、全库 100% 无损保数据 | 改动覆盖 3 个后端模块持久层（`agent`/`knowledge`/`identity`），需严格分 6 批独立验证，并安排一次约 1–2 分钟的生产停写冷备切库窗口 | **选定** |

---

## 3. 详细分批整合设计（总计净减 38 张表）

### 批次 1：`agent` 幂等回执与短命游标收口（`V5`，`-8 张`，批次 3 再吸纳 1 张）

- **本批合并旧表（9 张）**：
  `agent_operations`、`agent_approval_settings_operations`、`agent_conversation_model_operations`、`agent_embedding_operations`、`agent_execution_settings_operations`、`agent_memory_operations`、`agent_model_profile_operations`、`agent_model_provider_operations`、`agent_tool_service_operations`。
- **目标表（1 张：`agent_idempotency_operations`）**：
  ```sql
  CREATE TABLE public.agent_idempotency_operations (
      owner_id     varchar(36) NOT NULL REFERENCES public.identity_accounts(id),
      scope        varchar(48) NOT NULL,  -- 'approval_action' | 'approval_settings' | 'conversation_model' | 'embedding_settings' | 'execution_settings' | 'memory' | 'model_profile' | 'model_provider' | 'tool_service' | 'model_catalog_cursor' | 'stream_batch'
      scope_key    varchar(64) NOT NULL DEFAULT '', -- 会话ID / tool provider 名 / run_id 等二级隔离键，无则 ''
      operation_id varchar(36) NOT NULL,
      fingerprint  text,                  -- 请求指纹或 action||':'||digest（原无指纹的 scope 允许 NULL）
      receipt      jsonb NOT NULL,        -- 完整响应回执；approval_action 存 {"proposalId": "..."}
      created_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
      PRIMARY KEY (owner_id, scope, scope_key, operation_id)
  );
  CREATE INDEX agent_idempotency_operations_scope_created_idx
      ON public.agent_idempotency_operations (scope, created_at);
  ```
- **关键兼容细节（工程决定）**：
  - 经实测生产库 `agent_approval_settings` 及 `agent_approval_settings_operations` 无孤儿 `owner_id`（0 行孤儿）；`V5` 迁移脚本仍以 `WHERE EXISTS (SELECT 1 FROM identity_accounts a WHERE a.id = owner_id)` 防御性过滤以保迁移幂等安全。
  - `ModelProviders` 与 `ModelProfiles` 跨操作防重通过 `scope IN ('model_profile', 'model_provider')` 单表查询保持一致语义。
  - `ApprovalMapper` 原 `JOIN agent_proposals p ON p.id = o.proposal_id` 改为 `JOIN agent_proposals p ON p.id = o.receipt->>'proposalId'`。
  - **分作用域 TTL 清理策略**（挂入 `agent` 既有后台维护循环）：
    - `model_catalog_cursor`：保留 **1 天**（业务读时仍校验 30 分钟过期）；
    - `memory`：保留 **120 天**（长于 90 天记忆复核窗口，确保 `alreadyHandled` 去重不失效）；
    - `approval_action`：**豁免 TTL 清理**（保障 `GET /api/v1/agent/operations/{operationId}` 历史查询契约永不 404）；
    - 其余 `*_settings` / `model_profile` / `model_provider` / `tool_service` / `conversation_model` / `stream_batch`：保留 **30 天**。

---

### 批次 2：`agent` 账号级受控 KV 配置 7 合 1（`V6`，`-6 张`）

- **合并旧表（7 张）**：
  `agent_approval_settings`、`agent_execution_settings`、`agent_memory_settings`、`agent_embedding_settings`、`agent_model_catalogs`、`agent_skill_preferences`，以及已完成历史使命的单例表 `agent_memory_review_backfill`。
- **目标表（1 张：`agent_account_settings`）**：
  ```sql
  CREATE TABLE public.agent_account_settings (
      owner_id     varchar(36) NOT NULL REFERENCES public.identity_accounts(id),
      setting_type varchar(48) NOT NULL, -- 'approval' | 'execution' | 'memory' | 'embedding' | 'model_catalog' | 'skill_preferences'
      value        jsonb NOT NULL,
      revision     bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
      updated_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
      PRIMARY KEY (owner_id, setting_type)
  );
  CREATE INDEX agent_account_settings_embedding_enabled_idx
      ON public.agent_account_settings (updated_at DESC)
      WHERE setting_type = 'embedding' AND (value->>'enabled')::boolean = true;
  ```
- **各 `setting_type` 强类型 JSONB 结构（对应 Java `record`）与初始版本号**：
  - `'approval'`（初始 `revision = 0`）：`{"defaultMode": "..."}`
  - `'execution'`（初始 `revision = 0`）：`{"requested": {...}}`
  - `'model_catalog'`（初始 `revision = 0`）：`{"defaultSource": "...", "defaultProfileId": "..."}`
  - `'memory'`（初始 `revision = 1`）：`{"enabled": true, "evidenceAfter": "...", "evidenceMessageId": "..."}`
  - `'embedding'`（初始 `revision = 1`）：`{"enabled": true, "providerId": "...", "modelName": "...", "dimensions": null}`
  - `'skill_preferences'`（初始 `revision = 1`）：`{"overrides": {"skillId": false}}`
- **依赖视图同步重建**：
  - `V6` 在 `DROP TABLE agent_memory_settings` **之前**，`CREATE OR REPLACE VIEW public.agent_memory_review_sources` 改为从 `agent_account_settings (setting_type = 'memory')` 读取 `enabled`、`evidence_after`、`evidence_message_id`（`agent_schedule_occurrences` 引用待批次 4 同步切换）。
- **外键与回填说明**：
  - `revision >= 0` 完整保留既有 `0` 起步和 `1` 起步两类 API/测试契约；
  - `provider_id` / `default_profile_id` 均采用软归档机制，服务层既有归档拦截与容错回退完整保留；
  - 移除 `agent_memory_review_backfill` 表及一次性历史回填代码，保留常规实时 `MemoryReviewQueue`。

---

### 批次 3：`agent` 模型目录、会话属性与 MCP OAuth 瘦身（`V7`，`-5 张`）

1. **合并 `agent_model_profile_versions` + `agent_model_configuration_versions`（`-1`）**：
   - 将 `configuration_versions` 的 `model_name`、`enabled`、`created_at`、`reasoning_summary`、`provider_version_id`、`configuration_revision` 并入统一表 `agent_model_profile_versions`（以 `version_id` 为主键，带 `(version_id, owner_id)` 唯一约束）。
   - `profile_id` 保持**可空**并通过 `LEFT JOIN` 从 `agent_model_configuration_versions` 迁移（经实测生产 13 行严格 1:1、0 孤儿，允许可空同时兼容历史上独立的配置版本测试夹具）。
   - `agent_model_profiles.current_version_id -> agent_model_profile_versions(version_id, owner_id)` 设为 `DEFERRABLE INITIALLY DEFERRED`（与 `agent_model_provider_current_fk` 一致），优雅解决双向循环外键。
   - **保留不动**：`agent_model_providers` 与 `agent_model_provider_versions`（不可变凭据版本）。
2. **用统一 KV 表替代 `agent_model_catalog_cursors`（`-1`，零 OpenAPI 变更）**：
   - 保持 `openapi.yaml` 中 `cursor` 与 `nextCursor` 为标准 `format: uuid` **零改动**；
   - 将 30 分钟短命 UUID 游标直接存入批次 1 的 `agent_idempotency_operations`（`scope = 'model_catalog_cursor'`、`operation_id = cursorUuid`、`receipt = {"catalogRevision": ..., "afterProfileId": ..., "expiresAt": ...}`），完整保留 owner 归属、目录版本冲突检测（`REVISION_CONFLICT`）、按 `p.id` 排序及纯 PG 测试兼容性，同时删除 `agent_model_catalog_cursors` 表。
3. **`agent_conversation_model_selections` 收回 `agent_conversations`（`-1`）**：
   - 为 `agent_conversations` 新增 `attributes jsonb NOT NULL DEFAULT '{}'::jsonb` 与 `model_selection_revision bigint NOT NULL DEFAULT 1`，将 `selection` 存进 `attributes->'modelSelection'`，并作为后续对话级可扩展属性的统一 KV 容器。
4. **`agent_model_request_bindings` + `agent_model_reservations` 合为 `agent_model_calls`（`-1`）**：
   - 合并为 1 张 `agent_model_calls`，以 `request_id` 为主键（与原 `operation_id` 对齐），支持两阶段 Upsert：
     - `binding jsonb`、`selection_revision`、`budget_epoch`、`reserved_output`、`charged_output` 均允许可空，同时兼容“先写 binding 再 `reserveModel`”的常规路径和“仅调 `reserveModel` 不写 binding”的直连模型路径；
   - **依赖视图同步重建**：在 `DROP TABLE` 之前同步 `CREATE OR REPLACE VIEW` 更新 `agent_memory_reviews_waiting_for_model` 与 `agent_workspace_model_requests`（显式加 `WHERE binding IS NOT NULL AND reserved_output IS NOT NULL` 精确还原原 `INNER JOIN` 语义），确保下游 `agent_workspace_activity` 与 `workspace_object_activity` 零破坏。
5. **`agent_mcp_oauth_states` 收回 `agent_mcp_connections`（`-1`）**：
   - 在 `agent_mcp_connections` 增加 `oauth_state_hash varchar(128)`（建部分唯一索引 `WHERE oauth_state_hash IS NOT NULL`）与 `oauth_state jsonb`（存 `sessionDigest, revision, issuer, tokenEndpoint, verifierCiphertext, expiresAt, consumedAt`）。
   - `consumeOAuth(stateHash)` 与 `claimRefresh` 变为同表原子行级操作，零跨表 `NOT EXISTS`，零新增 Redis 依赖。

---

### 批次 4：`agent` 任务旁路表与统一工具调用记录（`V8`，`-10 张`）

1. **5 张任务启动期冻结/1:1 旁路表收回 `agent_tasks`（`-5`）**：
   - 收回：`agent_task_capabilities`、`agent_execution_policies`、`agent_task_sandbox`、`agent_task_tool_services`、`agent_schedule_occurrences`。
   - **明确保留 `agent_task_mcp_business_access`**：它是 1:N 运行期增量授权关联表，带指向 `agent_mcp_business_grants` 的外键且被 4 个 Mapper 直接 SQL Join，保留独立表可避免放大 `agent_tasks` 行锁竞争。
   - 为 `agent_tasks` 新增 `attributes jsonb NOT NULL DEFAULT '{}'::jsonb`（按结构化 key 存 `capabilities`、`executionPolicies`（按 `budgetEpoch` 字符串分键保存全量 epoch）、`sandbox`、`toolServices`）及显式索引列 `schedule_id varchar(36)` + `scheduled_for timestamptz`（保留唯一约束 `(schedule_id, scheduled_for) WHERE schedule_id IS NOT NULL` 与 FK 到 `agent_schedules`）。
   - **同步更新 SQL 函数与视图**：
     - `CREATE OR REPLACE FUNCTION public.agent_budget_limit(task, metric)` 改从 `agent_tasks.attributes->'executionPolicies'->(t.budget_epoch::text)` 与 `agent_tasks.attributes->'sandbox'->>'activated'` 读取限额，保留错误码 `22023` 与默认常量；
     - `CREATE OR REPLACE VIEW public.agent_memory_review_sources` 改用 `t.schedule_id IS NULL` 替换对 `agent_schedule_occurrences` 的 `NOT EXISTS` 查询。
   - `agent_task_tool_services` 仅在任务启动时冻结写入一次、运行期只读，目标 `agent_tool_service_versions` 为不可变追加表（无硬删路径），移除该外键无悬挂风险。
2. **2 张 `(task_id, goal_revision)` 轮次表合为 `agent_task_revisions`（`-1`）**：
   - 合并 `agent_task_context_snapshots` 与 `agent_task_results` → `agent_task_revisions(task_id, goal_revision, owner_id, context_snapshot jsonb, result_kind, result_body, completion_check jsonb, created_at, updated_at)`，主键 `(task_id, goal_revision)`。
3. **5 张工具调用去重/回执表合为 1 张 `agent_tool_calls`（`-4`）**：
   - 合并：`agent_tool_attempts`、`agent_schedule_calls`、`agent_delegation_calls`、`agent_mcp_calls`、`agent_sandbox_commands`。
   - 字段规格：`call_id varchar(200)`、`tool_name varchar(200)`（对齐原表上限，杜绝截断），其余含 `id, owner_id, task_id, run_id, goal_revision, call_kind, target_id, input_hash, status, charged, result_hash, payload jsonb, created_at, updated_at`，外键 `(task_id, owner_id) REFERENCES agent_tasks(id, owner_id) ON DELETE CASCADE`（显式接受放弃指向 `mcp_connections` / `sandbox_runs` / `runs` 的 3 条多态次级外键，因目标实体均通过 `task_id` 级联或软撤销管理）。
   - **精准唯一约束**：
     ```sql
     CREATE UNIQUE INDEX agent_tool_calls_idempotent_call_idx
         ON public.agent_tool_calls (task_id, goal_revision, call_kind, call_id)
         WHERE call_kind <> 'tool_attempt';
     ```
     保证 `tool_attempt` 保持多行重试审计语义，同时 `schedule` / `delegation` / `mcp` / `sandbox_command` 严格按 `(task_id, goal_revision, call_kind, call_id)` 支持 `ON CONFLICT` 幂等与单行查询。

---

### 批次 5：`agent` 流式输出、长期记忆观察与子代理步骤收口（`V9`，`-4 张`）

1. **流式输出 3 张 → 1 张（`-2`）**：
   - 移除 100% 纯写不读的 `agent_stream_segments`（`-1`）。
   - 将 `agent_stream_batches` 批次去重并入 `agent_idempotency_operations`（`scope = 'stream_batch'`，`scope_key = run_id`，`operation_id = batchId`，`fingerprint = input_sha256`，`receipt = {"taskId":..., "goalRevision":..., "ordinal":...}`），并在 `agent_runs` 增加 `last_stream_ordinal bigint NOT NULL DEFAULT 0` 支持 O(1) 获取上一批序号（`-1`）；同步更新 `backend/scripts/agent_performance_acceptance.py` 与 `test_agent_performance.py` 的 SQL 统计匹配模式。
2. **`agent_preference_observations` 并入 `agent_memories`（`-1`）**：
   - 为 `agent_memories` 增加 `status varchar(16) NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'revoked'))`、可空 `assertion_hash varchar(64)`、`source_message_id varchar(36)`、`quote_start integer`、`quote_length integer`（完整兼容历史观察回退路径）。
   - 约束与索引：
     - `agent_memories_active_topic_check` 调整为 `CHECK (status <> 'active' OR (preference_topic IS NOT NULL AND char_length(preference_topic) > 0))`；
     - `UNIQUE (owner_id, preference_key) WHERE status = 'active'`（保持活跃记忆一键一条）；
     - `UNIQUE (owner_id, preference_key) WHERE status = 'pending'`（**保持原待印证观察一键一条 `ON CONFLICT (owner_id, preference_key) DO UPDATE` 语义**）；
     - `source_task_id` 与 `source_message_id` 统一采用 `ON DELETE SET NULL`（绝不级联误删已转正活跃记忆；孤立 `pending` 项随 90 天定时清理过期）。
   - 迁移旧 `agent_preference_observations`（实测生产 0 行，兼容旧测试夹具：对 `assertion IS NULL` 行迁移时 `COALESCE(assertion, '')`）；更新 `MybatisPersonalMemoryStore`、`PreferenceReviewMapper`、`MemoryEmbeddingMapper` 统一按 `status` 过滤。
3. **`agent_delegated_task_steps` 收进 `agent_delegated_tasks`（`-1`）**：
   - 为 `agent_delegated_tasks` 新增 `steps jsonb NOT NULL DEFAULT '[]'::jsonb`，消除子步骤附表与 N+1 查询。

---

### 批次 6：非 Agent 模块内部顺手收口（`V10`，`-5 张`，严守模块边界）

1. **`identity` 模块（`-1`）**：
   - `settings_preferences`（`theme, document_font, document_width`）并入 `identity_accounts.preferences jsonb NOT NULL DEFAULT '{}'::jsonb`。
2. **`knowledge` 模块（`-4`）**：
   - **`knowledge_document_navigation_state` 并入 `knowledge_document_navigation`（`-1`）**：保留 `knowledge_document_navigation` 独立表及其 `UNIQUE NULLS NOT DISTINCT (owner_id, parent_id, "position") DEFERRABLE INITIALLY DEFERRED` 约束与 `TrashMapper.clearNavigation` 行为，仅将 `favorited_at` / `visited_at` 两列并入该表（`-1`）。
   - **`knowledge_document_checkpoints` 收回 `knowledge_document_versions`（`-1`）**：新增 `checkpoint_summary text` 与 `checkpoint_created_at timestamptz` 列。
   - **3 张幂等表合并为 `knowledge_operations`（`-2`）**：合并 `knowledge_document_creations`、`knowledge_content_edits`、`exchange_import_operations` → `knowledge_operations(owner_id, scope, scope_key, operation_id, request_hash, digest, document_id, receipt jsonb, created_at)`：
     - 保留部分唯一索引 `UNIQUE (document_id) WHERE scope = 'document_create' AND document_id IS NOT NULL`；
     - 历史无 `created_at` 行迁移时以 `clock_timestamp()` 回填；
     - 在 `knowledge` 模块内新增受配置开关（`backend.knowledge.cleanup-enabled`，默认 `true`）控制的低频清理任务，严格在本模块内清理超过 **30 天** 的已完成幂等记录（排除 `scope = 'exchange_import' AND receipt->>'state' = 'uploading'`）。
3. **`asset` 模块（`0` 变更）**：
   - 保留 `asset_ephemeral_expirations` 不动，确保 S3 远端删除前占坑与多调用方 `OPERATION_CONFLICT` 检测零削弱。
4. **验证视图**：确认 `knowledge_workspace_activity`、`knowledge_workspace_unnamed_titles` 等视图在 `V10` 中保持 100% 兼容。

---

### 整合后全库表数精确汇总（119 → 81 张）

| 模块 | 整合前 | 净减少 | 整合后 | 变动摘要 |
| --- | ---: | ---: | ---: | --- |
| `agent` | 79 | **-33** | **46** | 批次 1(`-8`) + 批次 2(`-6`) + 批次 3(`-5`) + 批次 4(`-10`) + 批次 5(`-4`) |
| `knowledge`（含 `exchange`） | 15 | **-4** | **11** | `navigation_state` 并入 `navigation`(`-1`)、`checkpoints` 收回 `versions`(`-1`)、3 幂等表合 1(`-2`) |
| `capture` | 8 | 0 | **8** | 结构规整，不变 |
| `publishing` | 7 | 0 | **7** | 结构规整，不变 |
| `asset` | 6 | 0 | **6** | 保留 `ephemeral_expirations` 预占安全边界，不变 |
| `identity`（含 `settings`） | 4 | **-1** | **3** | `settings_preferences` 并入 `identity_accounts`(`-1`) |
| **合计** | **119** | **-38** | **81** | **净砍 38 张表（-31.9%），零 OpenAPI 变更，零安全/锁语义降级** |

---

## 4. 两阶段交付与生产安全切库方案（选项 1b）

### 第一阶段：6 批增量迁移开发与全量验收（`V5`–`V10`，本地推进）

- 每一批各自为一个独立增量 Flyway 迁移（`V5`–`V10`）与对应的 Java 持久层重构：
  1. 建新表 / 加新列；
  2. `INSERT ... SELECT` / `UPDATE` 无损迁入旧表全部数据；
  3. 同步 `CREATE OR REPLACE VIEW` / `CREATE OR REPLACE FUNCTION`；
  4. 切换 Java Mapper/Store 并跑通全量单测、ArchUnit 门禁、OpenAPI 契约测试与隔离 `pgvector/pgvector:0.8.2-pg17` 集成测试；
  5. `DROP TABLE` 废弃旧表。

### 第二阶段：压回干净单文件 `V1__initial_schema.sql` + 生产原子切库

第一阶段全绿后（且推送 `origin/main` 之前）：

1. **导出全新干净单文件 `V1__initial_schema.sql`**：在全新 `pgvector/pgvector:0.8.2-pg17` 空库跑完 `V1`–`V10`，导出规范化单文件 `V1__initial_schema.sql`（保留条件 `CREATE EXTENSION vector`、`pg_trgm`、81 张表、8 个视图、全部约束/部分 HNSW 索引/触发器与 `agent_budget_limit`），删除 `V2`–`V10`，更新 `MigrationBaselineContractTest`。
2. **编写并实测生产原子切库脚本 `backend/scripts/prod_cutover_v4_schema_consolidation.sql`**：
   - 将现网运行 `V1`–`V4`（119 张表）的数据库在一个事务内 **100% 无损** 转换为 81 张表并重写 `flyway_schema_history` 至新 `V1`；
   - **不同于 Harness v3 切库：本次不清空任何对话、任务、消息、记忆或向量数据，全量无损迁移！**
   - 更新 `ProdCutoverParityIT`：在隔离 `pgvector` 容器上从当前 `V1`–`V4` 夹具灌入全业务数据 → 执行切库脚本 → 逐表/逐列/逐约束/逐索引/逐视图/逐触发器/逐函数比对与全新空库跑新 `V1` 100% 等价，并启动正式应用确认 Flyway 校验通过与全部数据完整可读。
3. **生产停写切库与上线（必须先获用户最终授权确认）**：
   - 停后端写容器 → `pg_dump -Fc` 全库冷备并验备份 → 记录切库前全表行数基线 → 执行 `prod_cutover_v4_schema_consolidation.sql` 并校验 81 表与数据行数 → 推送 `main` 部署新镜像 → 核验镜像 SHA、Flyway 校验零报错、`https://kb.ddonts.com/health/ready = 200 UP` 及核心链路验证。
4. **文档同步**：更新 `backend/AGENTS.md`、`docs/operations.md`、`docs/architecture.md`、`docs/designs/agent-layered-memory.md`、`backend/docs/operations.md`。

---

## 5. 留给实施计划（Builder）自主决定的细节

- 每张合并表的具体辅助索引设计（不引入全表扫描退化）。
- `agent_conversations.attributes` 收回 `agent_conversation_model_selections` 之外，是否一并收回其余低频对话列（按查询改动最小化决定，不破坏锁粒度）。
- `agent_account_settings` 与 `agent_idempotency_operations` 的共享 Mapper / Store 类拆分方式（需满足 Checkstyle `FileLength <= 600`、`CyclomaticComplexity <= 20` 与 `AgentStoreNamingTest`）。
- 批次 1–6 开发期间 `V5`–`V10` 夹具与测试组织方式。
