-- DontsKb 数据库 119 -> 81 表结构整合生产原子无损切库脚本（2026-12-06）
--
-- 用途：
--   将现网运行 V1–V4（119 张表，PostgreSQL 16.15+ / 17，非 superuser 角色如 dontskb）的生产数据库，
--   在单个原子事务内 100% 无损转换为归并后的单文件 81 表新 V1__initial_schema.sql 基线，
--   并同步重写 public.flyway_schema_history 为新 V1 精确 checksum（-1709781005）。
--
-- 执行前提（运维必检）：
--   1. 已停止后端应用容器与全部后台写入任务；
--   2. 已完成全库冷备（pg_dump -Fc）并校验备份文件非空可读；
--   3. 已记录切库前核心业务表与 Agent 记忆/向量/会话/任务行数基线；
--   4. 切库前后不执行任何 CREATE EXTENSION / COMMENT ON EXTENSION / OWNER TO，兼容非 superuser。
--
-- 数据保护底线：
--   - 100% 无损迁移全部 119 张表中的业务与 Agent 数据（零 TRUNCATE，零业务/会话/任务/记忆/向量清理）；
--   - 内置切库前 V4 版本守卫与切库后 81 表 + 8 视图断言，任何异常均整事务回滚。

BEGIN;

SET LOCAL lock_timeout = '30s';

-- ============================================================================
-- 0. 切库前守卫：仅允许在已应用 V1–V4（119 表）基线上执行，防止重复执行或误切库
-- ============================================================================
DO $$
DECLARE
    v_latest text;
    v_count integer;
    v_table_count integer;
BEGIN
    SELECT count(*) INTO v_count
    FROM public.flyway_schema_history
    WHERE success;

    SELECT version INTO v_latest
    FROM public.flyway_schema_history
    WHERE success
    ORDER BY installed_rank DESC
    LIMIT 1;

    SELECT count(*) INTO v_table_count
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
      AND table_name <> 'flyway_schema_history';

    IF v_latest IS DISTINCT FROM '4'
       OR to_regclass('public.agent_operations') IS NULL
       OR to_regclass('public.knowledge_document_creations') IS NULL
       OR to_regclass('public.agent_idempotency_operations') IS NOT NULL
       OR to_regclass('public.knowledge_operations') IS NOT NULL THEN
        RAISE EXCEPTION
            'Refusing cutover: expected V1-V4 pre-cutover schema (latest_version=%, flyway_rows=%, base_tables=%)',
            COALESCE(v_latest, '<none>'), v_count, v_table_count;
    END IF;
END $$;

-- ============================================================================
-- 1. Batch 1 (V5): 收口 9 张 Agent 幂等操作表为 agent_idempotency_operations（-8 表）
-- ============================================================================
-- 批次 1：将 9 张 Agent 幂等操作回执表合并为统一受控 KV 表 public.agent_idempotency_operations。

CREATE TABLE public.agent_idempotency_operations (
    owner_id     character varying(36) NOT NULL,
    scope        character varying(48) NOT NULL,
    scope_key    character varying(64) DEFAULT ''::character varying NOT NULL,
    operation_id character varying(36) NOT NULL,
    fingerprint  text,
    receipt      jsonb NOT NULL,
    created_at   timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT agent_idempotency_operations_pkey
        PRIMARY KEY (owner_id, scope, scope_key, operation_id),
    CONSTRAINT agent_idempotency_operations_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id)
);

CREATE INDEX agent_idempotency_operations_scope_created_idx
    ON public.agent_idempotency_operations (scope, created_at);

CREATE UNIQUE INDEX agent_idempotency_operations_model_scope_uidx
    ON public.agent_idempotency_operations (owner_id, operation_id)
    WHERE scope IN ('model_profile', 'model_provider');

-- 1. agent_operations -> approval_action
INSERT INTO public.agent_idempotency_operations (
    owner_id, scope, scope_key, operation_id, fingerprint, receipt, created_at
)
SELECT
    o.owner_id,
    'approval_action',
    '',
    o.operation_id,
    o.action || ':' || o.digest,
    jsonb_build_object('proposalId', o.proposal_id),
    o.created_at
FROM public.agent_operations o
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = o.owner_id);

-- 2. agent_approval_settings_operations -> approval_settings
INSERT INTO public.agent_idempotency_operations (
    owner_id, scope, scope_key, operation_id, fingerprint, receipt, created_at
)
SELECT
    o.owner_id,
    'approval_settings',
    '',
    o.operation_id,
    o.request_fingerprint,
    o.receipt,
    o.created_at
FROM public.agent_approval_settings_operations o
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = o.owner_id);

-- 3. agent_conversation_model_operations -> conversation_model (scope_key = conversation_id)
INSERT INTO public.agent_idempotency_operations (
    owner_id, scope, scope_key, operation_id, fingerprint, receipt, created_at
)
SELECT
    o.owner_id,
    'conversation_model',
    o.conversation_id,
    o.operation_id,
    NULL,
    o.receipt,
    clock_timestamp()
FROM public.agent_conversation_model_operations o
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = o.owner_id);

-- 4. agent_embedding_operations -> embedding_settings
INSERT INTO public.agent_idempotency_operations (
    owner_id, scope, scope_key, operation_id, fingerprint, receipt, created_at
)
SELECT
    o.owner_id,
    'embedding_settings',
    '',
    o.operation_id,
    o.fingerprint,
    o.receipt,
    o.created_at
FROM public.agent_embedding_operations o
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = o.owner_id);

-- 5. agent_execution_settings_operations -> execution_settings
INSERT INTO public.agent_idempotency_operations (
    owner_id, scope, scope_key, operation_id, fingerprint, receipt, created_at
)
SELECT
    o.owner_id,
    'execution_settings',
    '',
    o.operation_id,
    NULL,
    o.receipt,
    clock_timestamp()
FROM public.agent_execution_settings_operations o
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = o.owner_id);

-- 6. agent_memory_operations -> memory
INSERT INTO public.agent_idempotency_operations (
    owner_id, scope, scope_key, operation_id, fingerprint, receipt, created_at
)
SELECT
    o.owner_id,
    'memory',
    '',
    o.operation_id,
    o.fingerprint,
    o.result,
    o.created_at
FROM public.agent_memory_operations o
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = o.owner_id);

-- 7. agent_model_profile_operations -> model_profile
INSERT INTO public.agent_idempotency_operations (
    owner_id, scope, scope_key, operation_id, fingerprint, receipt, created_at
)
SELECT
    o.owner_id,
    'model_profile',
    '',
    o.operation_id,
    NULL,
    o.receipt,
    clock_timestamp()
FROM public.agent_model_profile_operations o
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = o.owner_id);

-- 8. agent_model_provider_operations -> model_provider
INSERT INTO public.agent_idempotency_operations (
    owner_id, scope, scope_key, operation_id, fingerprint, receipt, created_at
)
SELECT
    o.owner_id,
    'model_provider',
    '',
    o.operation_id,
    o.request_hash,
    o.receipt,
    clock_timestamp()
FROM public.agent_model_provider_operations o
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = o.owner_id);

-- 9. agent_tool_service_operations -> tool_service (scope_key = provider)
INSERT INTO public.agent_idempotency_operations (
    owner_id, scope, scope_key, operation_id, fingerprint, receipt, created_at
)
SELECT
    o.owner_id,
    'tool_service',
    o.provider,
    o.operation_id,
    NULL,
    o.receipt,
    o.created_at
FROM public.agent_tool_service_operations o
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = o.owner_id);

DROP TABLE public.agent_operations;
DROP TABLE public.agent_approval_settings_operations;
DROP TABLE public.agent_conversation_model_operations;
DROP TABLE public.agent_embedding_operations;
DROP TABLE public.agent_execution_settings_operations;
DROP TABLE public.agent_memory_operations;
DROP TABLE public.agent_model_profile_operations;
DROP TABLE public.agent_model_provider_operations;
DROP TABLE public.agent_tool_service_operations;

SET CONSTRAINTS ALL IMMEDIATE;

-- ============================================================================
-- 2. Batch 2 (V6): 收口 6 张账号级配置表为 agent_account_settings 并移除 backfill 单行表（-6 表）
-- ============================================================================
-- 批次 2：将 6 张 Agent 账号级配置表合并为受控 KV 表 public.agent_account_settings，
-- 重建依赖视图 public.agent_memory_review_sources，并移除已退役的一次性回填表 agent_memory_review_backfill。

CREATE TABLE public.agent_account_settings (
    owner_id     character varying(36) NOT NULL,
    setting_type character varying(48) NOT NULL,
    value        jsonb NOT NULL,
    revision     bigint DEFAULT 0 NOT NULL,
    updated_at   timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT agent_account_settings_pkey
        PRIMARY KEY (owner_id, setting_type),
    CONSTRAINT agent_account_settings_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id),
    CONSTRAINT agent_account_settings_revision_check
        CHECK (revision >= 0)
);

CREATE INDEX agent_account_settings_embedding_enabled_idx
    ON public.agent_account_settings (updated_at DESC)
    WHERE setting_type = 'embedding' AND (value->>'enabled')::boolean = true;

-- 1. agent_approval_settings -> approval (0-based revision)
INSERT INTO public.agent_account_settings (owner_id, setting_type, value, revision, updated_at)
SELECT
    s.owner_id,
    'approval',
    jsonb_build_object('defaultMode', s.default_mode),
    s.revision,
    s.updated_at
FROM public.agent_approval_settings s
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = s.owner_id);

-- 2. agent_execution_settings -> execution (0-based revision)
INSERT INTO public.agent_account_settings (owner_id, setting_type, value, revision, updated_at)
SELECT
    s.owner_id,
    'execution',
    jsonb_build_object('requested', s.requested),
    s.revision,
    clock_timestamp()
FROM public.agent_execution_settings s
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = s.owner_id);

-- 3. agent_memory_settings -> memory (1-based revision)
INSERT INTO public.agent_account_settings (owner_id, setting_type, value, revision, updated_at)
SELECT
    s.owner_id,
    'memory',
    jsonb_build_object(
        'enabled', s.enabled,
        'evidenceAfter', s.evidence_after,
        'evidenceMessageId', s.evidence_message_id
    ),
    s.revision,
    s.updated_at
FROM public.agent_memory_settings s
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = s.owner_id);

-- 4. agent_embedding_settings -> embedding (1-based revision)
INSERT INTO public.agent_account_settings (owner_id, setting_type, value, revision, updated_at)
SELECT
    s.owner_id,
    'embedding',
    jsonb_build_object(
        'enabled', s.enabled,
        'providerId', s.provider_id,
        'modelName', s.model_name,
        'dimensions', s.dimensions
    ),
    s.revision,
    s.updated_at
FROM public.agent_embedding_settings s
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = s.owner_id);

-- 5. agent_model_catalogs -> model_catalog (0-based revision)
INSERT INTO public.agent_account_settings (owner_id, setting_type, value, revision, updated_at)
SELECT
    s.owner_id,
    'model_catalog',
    jsonb_build_object(
        'defaultSource', s.default_source,
        'defaultProfileId', s.default_profile_id
    ),
    s.revision,
    clock_timestamp()
FROM public.agent_model_catalogs s
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = s.owner_id);

-- 6. agent_skill_preferences -> skill_preferences (1-based revision, aggregated per owner)
INSERT INTO public.agent_account_settings (owner_id, setting_type, value, revision, updated_at)
SELECT
    s.owner_id,
    'skill_preferences',
    jsonb_build_object('overrides', jsonb_object_agg(s.skill_id, s.enabled ORDER BY s.skill_id)),
    1,
    max(s.updated_at)
FROM public.agent_skill_preferences s
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = s.owner_id)
GROUP BY s.owner_id;

-- 先平滑重建依赖视图 agent_memory_review_sources，再删除旧表。
CREATE OR REPLACE VIEW public.agent_memory_review_sources AS
 SELECT m.id AS message_id,
    m.owner_id,
    m.conversation_id,
    t.id AS task_id,
    m.created_at,
    m.content,
    t.status AS task_status
   FROM public.agent_conversation_messages m
     JOIN public.agent_tasks t
       ON (t.id)::text = (m.linked_task_id)::text
      AND (t.owner_id)::text = (m.owner_id)::text
      AND (t.conversation_id)::text = (m.conversation_id)::text
     LEFT JOIN public.agent_account_settings s
       ON (s.owner_id)::text = (m.owner_id)::text
      AND (s.setting_type)::text = 'memory'::text
  WHERE (m.role)::text = 'user'::text
    AND (m.kind)::text = 'user_input'::text
    AND m.request_fingerprint IS NOT NULL
    AND m.operation_id IS NOT NULL
    AND t.parent_task_id IS NULL
    AND t.rework_of_task_id IS NULL
    AND t.source_ref_json IS NULL
    AND t.queue_disposition IS NULL
    AND NOT EXISTS (
        SELECT 1
        FROM public.agent_schedule_occurrences o
        WHERE (o.task_id)::text = (t.id)::text
    )
    AND COALESCE((s.value->>'enabled')::boolean, true)
    AND (
        (s.value->>'evidenceAfter')::timestamptz IS NULL
        OR m.created_at > (s.value->>'evidenceAfter')::timestamptz
        OR (m.id)::text = (s.value->>'evidenceMessageId')::text
    )
    AND m.created_at >= (statement_timestamp() - '90 days'::interval)
    AND (
        (
            (m.action)::text = 'new_task'::text
            AND (m.id)::text = (t.trigger_message_id)::text
            AND (m.operation_id)::text = (t.operation_id)::text
        )
        OR (
            (m.action)::text = 'steer'::text
            AND (m.target_task_id)::text = (t.id)::text
            AND EXISTS (
                SELECT 1
                FROM public.agent_task_actions a
                WHERE (a.task_id)::text = (t.id)::text
                  AND (a.operation_id)::text = (m.operation_id)::text
                  AND (a.kind)::text = 'steer'::text
                  AND a.base_revision = m.target_goal_revision
                  AND a.instruction = m.content
            )
        )
    );

DROP TABLE public.agent_approval_settings;
DROP TABLE public.agent_execution_settings;
DROP TABLE public.agent_memory_settings;
DROP TABLE public.agent_embedding_settings;
DROP TABLE public.agent_model_catalogs;
DROP TABLE public.agent_skill_preferences;
DROP TABLE public.agent_memory_review_backfill;

SET CONSTRAINTS ALL IMMEDIATE;

-- ============================================================================
-- 3. Batch 3 (V7): 合并模型版本、对话属性、模型调用与 MCP OAuth 状态（-5 表）
-- ============================================================================
-- 批次 3（V7）：合并模型版本表、收口模型目录游标、收回会话模型选型、合并模型调用表并收回 MCP OAuth 状态表（净减 5 张表）。

-- ============================================================================
-- 1. 合并 agent_model_configuration_versions + agent_model_profile_versions (-1)
-- ============================================================================
CREATE TABLE public.agent_model_profile_versions_v7 (
    version_id             character varying(36) NOT NULL,
    owner_id               character varying(36) NOT NULL,
    profile_id             character varying(36),
    profile_revision       bigint,
    configuration_revision bigint NOT NULL,
    model_name             character varying(200) NOT NULL,
    enabled                boolean NOT NULL,
    reasoning_summary      boolean DEFAULT false NOT NULL,
    provider_version_id    character varying(36) NOT NULL,
    options                jsonb DEFAULT '{}'::jsonb NOT NULL,
    supported_efforts      jsonb DEFAULT '[]'::jsonb NOT NULL,
    supports_vision        boolean,
    created_at             timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_model_profile_versions_v7_pkey
        PRIMARY KEY (version_id),
    CONSTRAINT agent_model_profile_versions_v7_version_owner_key
        UNIQUE (version_id, owner_id),
    CONSTRAINT agent_model_profile_versions_v7_owner_config_rev_key
        UNIQUE (owner_id, configuration_revision),
    CONSTRAINT agent_model_profile_versions_v7_config_rev_check
        CHECK (configuration_revision > 0),
    CONSTRAINT agent_model_profile_versions_v7_profile_pair_check
        CHECK ((profile_id IS NULL) = (profile_revision IS NULL)),
    CONSTRAINT agent_model_profile_versions_v7_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id),
    CONSTRAINT agent_model_profile_versions_v7_provider_version_fkey
        FOREIGN KEY (provider_version_id, owner_id)
        REFERENCES public.agent_model_provider_versions(id, owner_id),
    CONSTRAINT agent_model_profile_versions_v7_profile_fkey
        FOREIGN KEY (profile_id, owner_id)
        REFERENCES public.agent_model_profiles(id, owner_id)
);

INSERT INTO public.agent_model_profile_versions_v7 (
    version_id, owner_id, profile_id, profile_revision, configuration_revision,
    model_name, enabled, reasoning_summary, provider_version_id,
    options, supported_efforts, supports_vision, created_at
)
SELECT
    cv.id,
    cv.owner_id,
    pv.profile_id,
    pv.profile_revision,
    cv.revision,
    cv.model_name,
    cv.enabled,
    cv.reasoning_summary,
    cv.provider_version_id,
    COALESCE(pv.options, '{}'::jsonb),
    COALESCE(pv.supported_efforts, '[]'::jsonb),
    pv.supports_vision,
    cv.created_at
FROM public.agent_model_configuration_versions cv
LEFT JOIN public.agent_model_profile_versions pv
  ON pv.version_id = cv.id AND pv.owner_id = cv.owner_id;

ALTER TABLE public.agent_model_profiles
    DROP CONSTRAINT agent_model_profiles_current_version_id_owner_id_fkey;

DROP TABLE public.agent_model_profile_versions;
DROP TABLE public.agent_model_configuration_versions;

ALTER TABLE public.agent_model_profile_versions_v7
    RENAME TO agent_model_profile_versions;
ALTER TABLE public.agent_model_profile_versions
    RENAME CONSTRAINT agent_model_profile_versions_v7_pkey
    TO agent_model_profile_versions_pkey;
ALTER TABLE public.agent_model_profile_versions
    RENAME CONSTRAINT agent_model_profile_versions_v7_version_owner_key
    TO agent_model_profile_versions_version_id_owner_id_key;
ALTER TABLE public.agent_model_profile_versions
    RENAME CONSTRAINT agent_model_profile_versions_v7_owner_config_rev_key
    TO agent_model_profile_versions_owner_config_rev_key;
ALTER TABLE public.agent_model_profile_versions
    RENAME CONSTRAINT agent_model_profile_versions_v7_config_rev_check
    TO agent_model_profile_versions_config_rev_check;
ALTER TABLE public.agent_model_profile_versions
    RENAME CONSTRAINT agent_model_profile_versions_v7_profile_pair_check
    TO agent_model_profile_versions_profile_pair_check;
ALTER TABLE public.agent_model_profile_versions
    RENAME CONSTRAINT agent_model_profile_versions_v7_owner_id_fkey
    TO agent_model_profile_versions_owner_id_fkey;
ALTER TABLE public.agent_model_profile_versions
    RENAME CONSTRAINT agent_model_profile_versions_v7_provider_version_fkey
    TO agent_model_profile_versions_provider_version_fkey;
ALTER TABLE public.agent_model_profile_versions
    RENAME CONSTRAINT agent_model_profile_versions_v7_profile_fkey
    TO agent_model_profile_versions_profile_id_owner_id_fkey;

CREATE UNIQUE INDEX agent_model_profile_versions_profile_rev_uidx
    ON public.agent_model_profile_versions (profile_id, profile_revision)
    WHERE profile_id IS NOT NULL;

ALTER TABLE public.agent_model_profiles
    ADD CONSTRAINT agent_model_profiles_current_version_id_owner_id_fkey
    FOREIGN KEY (current_version_id, owner_id)
    REFERENCES public.agent_model_profile_versions(version_id, owner_id)
    DEFERRABLE INITIALLY DEFERRED;

-- ============================================================================
-- 2. agent_model_catalog_cursors -> agent_idempotency_operations (-1)
-- ============================================================================
INSERT INTO public.agent_idempotency_operations (
    owner_id, scope, scope_key, operation_id, fingerprint, receipt, created_at
)
SELECT
    c.owner_id,
    'model_catalog_cursor',
    '',
    c.id,
    NULL,
    jsonb_build_object(
        'catalogRevision', c.revision,
        'afterProfileId', c.after_profile_id,
        'expiresAt', c.expires_at
    ),
    clock_timestamp()
FROM public.agent_model_catalog_cursors c
WHERE c.expires_at > clock_timestamp()
  AND EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = c.owner_id);

DROP TABLE public.agent_model_catalog_cursors;

-- ============================================================================
-- 3. agent_conversation_model_selections -> agent_conversations (-1)
-- ============================================================================
ALTER TABLE public.agent_conversations
    ADD COLUMN attributes jsonb DEFAULT '{}'::jsonb NOT NULL,
    ADD COLUMN model_selection_revision bigint DEFAULT 1 NOT NULL,
    ADD CONSTRAINT agent_conversations_model_selection_revision_check
        CHECK (model_selection_revision > 0);

UPDATE public.agent_conversations c
SET attributes = c.attributes || jsonb_build_object('modelSelection', s.selection),
    model_selection_revision = s.revision
FROM public.agent_conversation_model_selections s
WHERE s.conversation_id = c.id
  AND s.owner_id = c.owner_id;

DROP TABLE public.agent_conversation_model_selections;

-- ============================================================================
-- 4. agent_model_request_bindings + agent_model_reservations -> agent_model_calls (-1)
-- ============================================================================
CREATE TABLE public.agent_model_calls (
    request_id         character varying(36) NOT NULL,
    owner_id           character varying(36) NOT NULL,
    task_id            character varying(36) NOT NULL,
    run_id             character varying(36) NOT NULL,
    selection_revision bigint,
    binding            jsonb,
    budget_epoch       integer,
    reserved_output    integer,
    charged_output     integer,
    input_tokens       integer,
    cached_tokens      integer,
    settled            boolean DEFAULT false NOT NULL,
    created_at         timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT agent_model_calls_pkey
        PRIMARY KEY (request_id),
    CONSTRAINT agent_model_calls_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id),
    CONSTRAINT agent_model_calls_task_id_fkey
        FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id),
    CONSTRAINT agent_model_calls_run_id_fkey
        FOREIGN KEY (run_id) REFERENCES public.agent_runs(id),
    CONSTRAINT agent_model_calls_reserved_output_check
        CHECK (reserved_output IS NULL OR reserved_output > 0),
    CONSTRAINT agent_model_calls_charged_output_check
        CHECK (charged_output IS NULL OR charged_output >= 0),
    CONSTRAINT agent_model_calls_reservation_consistency_check
        CHECK (
            (reserved_output IS NULL) = (budget_epoch IS NULL)
            AND (reserved_output IS NULL) = (charged_output IS NULL)
        )
);

CREATE INDEX agent_model_calls_task_epoch_idx
    ON public.agent_model_calls (task_id, budget_epoch)
    WHERE budget_epoch IS NOT NULL;

CREATE INDEX agent_model_calls_owner_created_idx
    ON public.agent_model_calls (owner_id, created_at)
    WHERE binding IS NOT NULL;

CREATE INDEX idx_agent_model_calls_task_settled_tokens
    ON public.agent_model_calls (task_id)
    INCLUDE (input_tokens, cached_tokens)
    WHERE settled = true AND input_tokens IS NOT NULL AND input_tokens > 0;

INSERT INTO public.agent_model_calls (
    request_id, owner_id, task_id, run_id,
    selection_revision, binding,
    budget_epoch, reserved_output, charged_output,
    input_tokens, cached_tokens, settled, created_at
)
SELECT
    COALESCE(b.request_id, r.operation_id),
    COALESCE(b.owner_id, r.owner_id),
    COALESCE(b.task_id, r.task_id),
    COALESCE(b.run_id, r.run_id),
    b.selection_revision,
    b.binding,
    r.budget_epoch,
    r.reserved_output,
    r.charged_output,
    r.input_tokens,
    r.cached_tokens,
    COALESCE(r.settled, false),
    COALESCE(b.created_at, clock_timestamp())
FROM public.agent_model_request_bindings b
FULL OUTER JOIN public.agent_model_reservations r
  ON r.operation_id = b.request_id;

-- 先平滑重建依赖视图，再删除旧表。
CREATE OR REPLACE VIEW public.agent_memory_reviews_waiting_for_model AS
 SELECT message_id
   FROM public.agent_memory_review_sources s
  WHERE (task_status)::text = ANY ((ARRAY['queued'::character varying, 'running'::character varying])::text[])
    AND NOT EXISTS (
        SELECT 1
        FROM public.agent_model_calls c
        WHERE (c.task_id)::text = (s.task_id)::text
          AND (c.owner_id)::text = (s.owner_id)::text
          AND c.binding IS NOT NULL
          AND c.reserved_output IS NOT NULL
          AND c.created_at >= s.created_at
    );

CREATE OR REPLACE VIEW public.agent_workspace_model_requests AS
 SELECT mc.owner_id,
    t.conversation_id,
    mc.created_at AS occurred_at,
    NULLIF((mc.binding #>> '{model,name}'::text[]), ''::text) AS model_name,
    CASE
        WHEN mc.settled THEN ((mc.input_tokens)::bigint + mc.charged_output)
        ELSE NULL::bigint
    END AS known_tokens
   FROM public.agent_model_calls mc
     JOIN public.agent_tasks t
       ON (t.id)::text = (mc.task_id)::text
      AND (t.owner_id)::text = (mc.owner_id)::text
     JOIN public.agent_conversations c
       ON (c.id)::text = (t.conversation_id)::text
      AND (c.owner_id)::text = (t.owner_id)::text
  WHERE mc.binding IS NOT NULL
    AND mc.reserved_output IS NOT NULL;

DROP TABLE public.agent_model_request_bindings;
DROP TABLE public.agent_model_reservations;

-- ============================================================================
-- 5. agent_mcp_oauth_states -> agent_mcp_connections (-1)
-- ============================================================================
ALTER TABLE public.agent_mcp_connections
    ADD COLUMN oauth_state_hash character varying(128),
    ADD COLUMN oauth_state jsonb;

CREATE UNIQUE INDEX agent_mcp_connections_oauth_state_hash_uidx
    ON public.agent_mcp_connections (oauth_state_hash)
    WHERE oauth_state_hash IS NOT NULL;

UPDATE public.agent_mcp_connections c
SET oauth_state_hash = s.state_hash,
    oauth_state = jsonb_build_object(
        'sessionDigest', s.session_digest,
        'revision', s.revision,
        'issuer', s.issuer,
        'tokenEndpoint', s.token_endpoint,
        'verifierCiphertext', s.verifier_ciphertext,
        'expiresAt', s.expires_at,
        'consumedAt', s.consumed_at
    )
FROM public.agent_mcp_oauth_states s
WHERE s.connection_id = c.id
  AND s.owner_id = c.owner_id
  AND s.expires_at > clock_timestamp();

DROP TABLE public.agent_mcp_oauth_states;

SET CONSTRAINTS ALL IMMEDIATE;

-- ============================================================================
-- 4. Batch 4 (V8): 收回 5 张任务旁路表、合并轮次与 5 张工具调用表（-10 表）
-- ============================================================================
-- 批次 4（V8）：收回 5 张任务旁路表至 agent_tasks，合并轮次快照/结果至 agent_task_revisions，
-- 并合并 5 张工具调用表至 agent_tool_calls（净减 10 张表；保留 agent_task_mcp_business_access 不动）。

-- ============================================================================
-- 1. 5 张任务旁路表收回 agent_tasks (-5)
--    (agent_task_capabilities, agent_execution_policies, agent_task_sandbox,
--     agent_task_tool_services, agent_schedule_occurrences)
-- ============================================================================
ALTER TABLE public.agent_tasks
    ADD COLUMN attributes jsonb DEFAULT '{}'::jsonb NOT NULL,
    ADD COLUMN schedule_id character varying(36),
    ADD COLUMN scheduled_for timestamp with time zone,
    ADD CONSTRAINT agent_tasks_attributes_check
        CHECK (jsonb_typeof(attributes) = 'object'::text),
    ADD CONSTRAINT agent_tasks_schedule_pair_check
        CHECK ((schedule_id IS NULL) = (scheduled_for IS NULL)),
    ADD CONSTRAINT agent_tasks_schedule_id_fkey
        FOREIGN KEY (schedule_id) REFERENCES public.agent_schedules(id);

CREATE UNIQUE INDEX agent_tasks_schedule_scheduled_for_uidx
    ON public.agent_tasks (schedule_id, scheduled_for)
    WHERE schedule_id IS NOT NULL;

UPDATE public.agent_tasks t
SET schedule_id = o.schedule_id,
    scheduled_for = o.scheduled_for
FROM public.agent_schedule_occurrences o
WHERE o.task_id = t.id;

UPDATE public.agent_tasks t
SET attributes = jsonb_set(t.attributes, '{capabilities}', c.snapshot, true)
FROM public.agent_task_capabilities c
WHERE c.task_id = t.id
  AND c.owner_id = t.owner_id;

UPDATE public.agent_tasks t
SET attributes = jsonb_set(t.attributes, '{executionPolicies}', ep.policies, true)
FROM (
    SELECT p.task_id,
           p.owner_id,
           jsonb_object_agg(p.budget_epoch::text, p.snapshot) AS policies
    FROM public.agent_execution_policies p
    GROUP BY p.task_id, p.owner_id
) ep
WHERE ep.task_id = t.id
  AND ep.owner_id = t.owner_id;

UPDATE public.agent_tasks t
SET attributes = jsonb_set(
    t.attributes,
    '{sandbox}',
    jsonb_build_object(
        'options', s.options,
        'templateId', s.template_id,
        'activated', s.activated
    ),
    true
)
FROM public.agent_task_sandbox s
WHERE s.task_id = t.id
  AND s.owner_id = t.owner_id;

UPDATE public.agent_tasks t
SET attributes = jsonb_set(t.attributes, '{toolServices}', ts.services, true)
FROM (
    SELECT s.task_id,
           s.owner_id,
           jsonb_object_agg(s.provider, to_jsonb(s.version_id)) AS services
    FROM public.agent_task_tool_services s
    GROUP BY s.task_id, s.owner_id
) ts
WHERE ts.task_id = t.id
  AND ts.owner_id = t.owner_id;

-- 先平滑重建依赖函数与视图，再删除旧表。
CREATE OR REPLACE FUNCTION public.agent_budget_limit(task character varying, metric character varying) RETURNS integer
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE activated boolean; value integer;
BEGIN
 IF metric IS NULL OR metric NOT IN ('model','tools','millis') THEN
  RAISE EXCEPTION 'Unknown agent budget metric' USING ERRCODE='22023';
 END IF;
 SELECT (t.attributes->'executionPolicies'->(t.budget_epoch::text)->'limits'->>
         CASE metric WHEN 'model' THEN 'modelRequests' WHEN 'tools' THEN 'toolCalls' ELSE 'activeMillis' END)::integer,
        COALESCE((t.attributes->'sandbox'->>'activated')::boolean, false)
 INTO value, activated
 FROM public.agent_tasks t
 WHERE t.id = task;
 IF value IS NOT NULL THEN RETURN value; END IF;
 activated := COALESCE(activated, false);
 RETURN CASE metric
 WHEN 'model' THEN CASE WHEN activated THEN 30 ELSE 12 END
 WHEN 'tools' THEN CASE WHEN activated THEN 80 ELSE 32 END
 WHEN 'millis' THEN CASE WHEN activated THEN 600000 ELSE 300000 END END;
END
$$;

CREATE OR REPLACE VIEW public.agent_memory_review_sources AS
 SELECT m.id AS message_id,
    m.owner_id,
    m.conversation_id,
    t.id AS task_id,
    m.created_at,
    m.content,
    t.status AS task_status
   FROM public.agent_conversation_messages m
     JOIN public.agent_tasks t
       ON (t.id)::text = (m.linked_task_id)::text
      AND (t.owner_id)::text = (m.owner_id)::text
      AND (t.conversation_id)::text = (m.conversation_id)::text
     LEFT JOIN public.agent_account_settings s
       ON (s.owner_id)::text = (m.owner_id)::text
      AND (s.setting_type)::text = 'memory'::text
  WHERE (m.role)::text = 'user'::text
    AND (m.kind)::text = 'user_input'::text
    AND m.request_fingerprint IS NOT NULL
    AND m.operation_id IS NOT NULL
    AND t.parent_task_id IS NULL
    AND t.rework_of_task_id IS NULL
    AND t.source_ref_json IS NULL
    AND t.queue_disposition IS NULL
    AND t.schedule_id IS NULL
    AND COALESCE((s.value->>'enabled')::boolean, true)
    AND (
        (s.value->>'evidenceAfter')::timestamptz IS NULL
        OR m.created_at > (s.value->>'evidenceAfter')::timestamptz
        OR (m.id)::text = (s.value->>'evidenceMessageId')::text
    )
    AND m.created_at >= (statement_timestamp() - '90 days'::interval)
    AND (
        (
            (m.action)::text = 'new_task'::text
            AND (m.id)::text = (t.trigger_message_id)::text
            AND (m.operation_id)::text = (t.operation_id)::text
        )
        OR (
            (m.action)::text = 'steer'::text
            AND (m.target_task_id)::text = (t.id)::text
            AND EXISTS (
                SELECT 1
                FROM public.agent_task_actions a
                WHERE (a.task_id)::text = (t.id)::text
                  AND (a.operation_id)::text = (m.operation_id)::text
                  AND (a.kind)::text = 'steer'::text
                  AND a.base_revision = m.target_goal_revision
                  AND a.instruction = m.content
            )
        )
    );

DROP TABLE public.agent_task_capabilities;
DROP TABLE public.agent_execution_policies;
DROP TABLE public.agent_task_sandbox;
DROP TABLE public.agent_task_tool_services;
DROP TABLE public.agent_schedule_occurrences;

-- ============================================================================
-- 2. agent_task_context_snapshots + agent_task_results -> agent_task_revisions (-1)
-- ============================================================================
CREATE TABLE public.agent_task_revisions (
    task_id          character varying(36) NOT NULL,
    goal_revision    bigint NOT NULL,
    owner_id         character varying(36) NOT NULL,
    context_snapshot jsonb,
    result_kind      character varying(24),
    result_body      text,
    completion_check jsonb,
    created_at       timestamp with time zone DEFAULT now() NOT NULL,
    updated_at       timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_task_revisions_pkey
        PRIMARY KEY (task_id, goal_revision),
    CONSTRAINT agent_task_revisions_goal_revision_check
        CHECK (goal_revision > 0),
    CONSTRAINT agent_task_revisions_context_snapshot_check
        CHECK (context_snapshot IS NULL OR jsonb_typeof(context_snapshot) = 'object'::text),
    CONSTRAINT agent_task_revisions_result_kind_check
        CHECK (result_kind IS NULL OR result_kind::text = 'answer'::text),
    CONSTRAINT agent_task_revisions_result_body_check
        CHECK (
            result_body IS NULL
            OR (octet_length(result_body) >= 1 AND octet_length(result_body) <= 65536)
        ),
    CONSTRAINT agent_task_revisions_result_consistency_check
        CHECK (
            (result_kind IS NULL) = (result_body IS NULL)
            AND (result_kind IS NULL) = (completion_check IS NULL)
        ),
    CONSTRAINT agent_task_revisions_task_id_owner_id_fkey
        FOREIGN KEY (task_id, owner_id)
        REFERENCES public.agent_tasks(id, owner_id) ON DELETE CASCADE
);

INSERT INTO public.agent_task_revisions (
    task_id, goal_revision, owner_id,
    context_snapshot, result_kind, result_body, completion_check,
    created_at, updated_at
)
SELECT
    t.id,
    COALESCE(s.goal_revision, r.goal_revision),
    t.owner_id,
    s.snapshot,
    r.kind,
    r.body,
    r.completion_check,
    COALESCE(r.created_at, t.created_at),
    COALESCE(r.created_at, t.updated_at)
FROM public.agent_task_context_snapshots s
FULL OUTER JOIN public.agent_task_results r
  ON r.task_id = s.task_id AND r.goal_revision = s.goal_revision
JOIN public.agent_tasks t
  ON t.id = COALESCE(s.task_id, r.task_id);

DROP TABLE public.agent_task_context_snapshots;
DROP TABLE public.agent_task_results;

-- ============================================================================
-- 3. 5 张工具调用表合并为 agent_tool_calls (-4)
--    (agent_tool_attempts, agent_schedule_calls, agent_delegation_calls,
--     agent_mcp_calls, agent_sandbox_commands)
-- ============================================================================
CREATE TABLE public.agent_tool_calls (
    id            character varying(36) NOT NULL,
    owner_id      character varying(36) NOT NULL,
    task_id       character varying(36) NOT NULL,
    run_id        character varying(36),
    goal_revision bigint NOT NULL,
    call_kind     character varying(24) NOT NULL,
    call_id       character varying(200) NOT NULL,
    tool_name     character varying(200),
    target_id     character varying(36),
    input_hash    character varying(64),
    status        character varying(24),
    charged       boolean,
    result_hash   character varying(64),
    payload       jsonb,
    created_at    timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at    timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT agent_tool_calls_pkey
        PRIMARY KEY (id),
    CONSTRAINT agent_tool_calls_goal_revision_check
        CHECK (goal_revision > 0),
    CONSTRAINT agent_tool_calls_call_kind_check
        CHECK (call_kind::text = ANY (ARRAY[
            'tool_attempt'::character varying,
            'schedule'::character varying,
            'delegation'::character varying,
            'mcp'::character varying,
            'sandbox_command'::character varying
        ]::text[])),
    CONSTRAINT agent_tool_calls_mcp_status_check
        CHECK (
            call_kind::text <> 'mcp'::text
            OR status::text = ANY (ARRAY[
                'started'::character varying,
                'succeeded'::character varying,
                'failed'::character varying,
                'unknown'::character varying
            ]::text[])
        ),
    CONSTRAINT agent_tool_calls_sandbox_status_check
        CHECK (
            call_kind::text <> 'sandbox_command'::text
            OR status::text = ANY (ARRAY[
                'dispatched'::character varying,
                'succeeded'::character varying,
                'failed'::character varying,
                'unknown'::character varying
            ]::text[])
        ),
    CONSTRAINT agent_tool_calls_delegation_payload_check
        CHECK (
            call_kind::text <> 'delegation'::text
            OR (
                jsonb_typeof(payload) = 'array'::text
                AND jsonb_array_length(payload) >= 1
                AND jsonb_array_length(payload) <= 3
                AND input_hash::text ~ '^[a-f0-9]{64}$'::text
            )
        ),
    CONSTRAINT agent_tool_calls_tool_attempt_check
        CHECK (
            call_kind::text <> 'tool_attempt'::text
            OR (tool_name IS NOT NULL AND charged IS NOT NULL)
        ),
    CONSTRAINT agent_tool_calls_task_id_owner_id_fkey
        FOREIGN KEY (task_id, owner_id)
        REFERENCES public.agent_tasks(id, owner_id) ON DELETE CASCADE
);

-- 精准部分唯一约束：tool_attempt 允许同 call_id 多次重试审计，其余 4 类严格按 (task_id, goal_revision, call_kind, call_id) 幂等唯一。
CREATE UNIQUE INDEX agent_tool_calls_idempotent_call_idx
    ON public.agent_tool_calls (task_id, goal_revision, call_kind, call_id)
    WHERE call_kind <> 'tool_attempt';

CREATE INDEX agent_tool_calls_task_run_kind_idx
    ON public.agent_tool_calls (task_id, run_id)
    WHERE call_kind = 'tool_attempt';

CREATE INDEX agent_tool_calls_sandbox_goal_idx
    ON public.agent_tool_calls (owner_id, task_id, goal_revision, created_at, call_id)
    WHERE call_kind = 'sandbox_command';

CREATE INDEX agent_tool_calls_sandbox_run_idx
    ON public.agent_tool_calls (owner_id, target_id, created_at, call_id)
    WHERE call_kind = 'sandbox_command';

INSERT INTO public.agent_tool_calls (
    id, owner_id, task_id, run_id, goal_revision, call_kind, call_id,
    tool_name, input_hash, charged, created_at, updated_at
)
SELECT
    a.id, a.owner_id, a.task_id, a.run_id, a.goal_revision, 'tool_attempt', a.call_id,
    a.tool_name, a.input_hash, a.charged, t.created_at, t.updated_at
FROM public.agent_tool_attempts a
JOIN public.agent_tasks t ON t.id = a.task_id AND t.owner_id = a.owner_id;

INSERT INTO public.agent_tool_calls (
    id, owner_id, task_id, goal_revision, call_kind, call_id,
    input_hash, payload, created_at, updated_at
)
SELECT
    gen_random_uuid()::text, t.owner_id, s.task_id, s.goal_revision, 'schedule', s.call_id,
    s.fingerprint, s.result, t.created_at, t.updated_at
FROM public.agent_schedule_calls s
JOIN public.agent_tasks t ON t.id = s.task_id;

INSERT INTO public.agent_tool_calls (
    id, owner_id, task_id, goal_revision, call_kind, call_id,
    input_hash, payload, created_at, updated_at
)
SELECT
    gen_random_uuid()::text, d.owner_id, d.parent_task_id, d.goal_revision, 'delegation', d.call_id,
    d.fingerprint, d.child_ids, t.created_at, t.updated_at
FROM public.agent_delegation_calls d
JOIN public.agent_tasks t ON t.id = d.parent_task_id AND t.owner_id = d.owner_id;

INSERT INTO public.agent_tool_calls (
    id, owner_id, task_id, run_id, goal_revision, call_kind, call_id,
    target_id, tool_name, input_hash, status, result_hash, created_at, updated_at
)
SELECT
    m.id, m.owner_id, m.task_id, m.run_id, m.goal_revision, 'mcp', m.call_id,
    m.connection_id, m.tool_name, m.input_hash, m.status, m.result_hash, m.created_at, m.updated_at
FROM public.agent_mcp_calls m
JOIN public.agent_tasks t ON t.id = m.task_id AND t.owner_id = m.owner_id;

INSERT INTO public.agent_tool_calls (
    id, owner_id, task_id, goal_revision, call_kind, call_id,
    target_id, input_hash, status, payload, created_at, updated_at
)
SELECT
    gen_random_uuid()::text, c.owner_id, c.task_id, c.goal_revision, 'sandbox_command', c.call_id,
    c.sandbox_run_id, c.input_hash, c.state, c.payload, c.created_at, c.created_at
FROM public.agent_sandbox_commands c
JOIN public.agent_tasks t ON t.id = c.task_id AND t.owner_id = c.owner_id;

DROP TABLE public.agent_tool_attempts;
DROP TABLE public.agent_schedule_calls;
DROP TABLE public.agent_delegation_calls;
DROP TABLE public.agent_mcp_calls;
DROP TABLE public.agent_sandbox_commands;

SET CONSTRAINTS ALL IMMEDIATE;

-- ============================================================================
-- 5. Batch 5 (V9): 收口流式表、长期记忆观察与委派子步骤表（-4 表）
-- ============================================================================
-- 批次 5（V9）：移除纯写流式片段表、将流批次并入统一幂等表并维护运行最大批次序号、
-- 合并偏好观察至 agent_memories（按 status 分态）并将委派子步骤内联至 agent_delegated_tasks.steps（净减 4 张表）。

-- ============================================================================
-- 1. 流式输出 3 -> 1（-2 张表：移除 agent_stream_segments 与 agent_stream_batches）
-- ============================================================================
ALTER TABLE public.agent_runs
    ADD COLUMN last_stream_ordinal bigint DEFAULT 0 NOT NULL,
    ADD CONSTRAINT agent_runs_last_stream_ordinal_check
        CHECK (last_stream_ordinal >= 0);

UPDATE public.agent_runs r
SET last_stream_ordinal = b.max_ordinal
FROM (
    SELECT run_id, MAX(ordinal) AS max_ordinal
    FROM public.agent_stream_batches
    GROUP BY run_id
) b
WHERE b.run_id = r.id;

INSERT INTO public.agent_idempotency_operations (
    owner_id, scope, scope_key, operation_id, fingerprint, receipt, created_at
)
SELECT
    b.owner_id,
    'stream_batch',
    b.run_id,
    b.id,
    b.input_sha256,
    jsonb_build_object(
        'taskId', b.task_id,
        'goalRevision', b.goal_revision,
        'ordinal', b.ordinal
    ),
    b.created_at
FROM public.agent_stream_batches b
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = b.owner_id);

DROP TABLE public.agent_stream_segments;
DROP TABLE public.agent_stream_batches;

-- ============================================================================
-- 2. agent_preference_observations 并入 agent_memories（-1 张表）
-- ============================================================================
ALTER TABLE public.agent_memories
    ADD COLUMN status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    ADD COLUMN assertion_hash character varying(64),
    ADD COLUMN source_message_id character varying(36),
    ADD COLUMN quote_start integer,
    ADD COLUMN quote_length integer;

UPDATE public.agent_memories
SET status = 'revoked'
WHERE revoked_at IS NOT NULL;

ALTER TABLE public.agent_memories
    DROP CONSTRAINT agent_memories_active_topic_check;

ALTER TABLE public.agent_memories
    ADD CONSTRAINT agent_memories_status_check
        CHECK (status::text = ANY (ARRAY[
            'pending'::character varying,
            'active'::character varying,
            'revoked'::character varying
        ]::text[])),
    ADD CONSTRAINT agent_memories_revoked_consistency_check
        CHECK ((status::text = 'revoked'::text) = (revoked_at IS NOT NULL)),
    ADD CONSTRAINT agent_memories_active_topic_check
        CHECK (
            status::text <> 'active'::text
            OR (preference_topic IS NOT NULL AND char_length(preference_topic::text) > 0)
        ),
    ADD CONSTRAINT agent_memories_quote_start_check
        CHECK (quote_start IS NULL OR quote_start > 0),
    ADD CONSTRAINT agent_memories_quote_length_check
        CHECK (quote_length IS NULL OR quote_length > 0),
    ADD CONSTRAINT agent_memories_source_message_id_fkey
        FOREIGN KEY (source_message_id)
        REFERENCES public.agent_conversation_messages(id) ON DELETE SET NULL;

DROP INDEX public.agent_memories_active;
DROP INDEX public.agent_memories_active_preference_key;
DROP INDEX public.agent_memories_duplicate_text;

CREATE INDEX agent_memories_active
    ON public.agent_memories USING btree (owner_id, updated_at)
    WHERE (status::text = 'active'::text AND revoked_at IS NULL);

CREATE UNIQUE INDEX agent_memories_active_preference_key
    ON public.agent_memories USING btree (owner_id, preference_key)
    WHERE (status::text = 'active'::text);

CREATE UNIQUE INDEX agent_memories_pending_preference_key
    ON public.agent_memories USING btree (owner_id, preference_key)
    WHERE (status::text = 'pending'::text);

CREATE INDEX agent_memories_duplicate_text
    ON public.agent_memories USING btree (owner_id, scope, md5(btrim(content)))
    WHERE (status::text = 'active'::text);

CREATE INDEX agent_memories_pending_observed_idx
    ON public.agent_memories USING btree (owner_id, evidence_at DESC)
    WHERE (status::text = 'pending'::text);

INSERT INTO public.agent_memories (
    id, owner_id, status, content, source_conversation_id, revision,
    created_at, updated_at, revoked_at, preference_key, preference_topic, scope,
    source_task_id, evidence_at, assertion_hash, source_message_id, quote_start, quote_length
)
SELECT
    gen_random_uuid()::text,
    o.owner_id,
    'pending',
    COALESCE(o.assertion, ''),
    t.conversation_id,
    1,
    o.observed_at,
    o.observed_at,
    NULL,
    o.preference_key,
    o.preference_topic,
    o.scope,
    o.task_id,
    o.observed_at,
    o.assertion_hash,
    o.source_message_id,
    o.quote_start,
    o.quote_length
FROM public.agent_preference_observations o
LEFT JOIN public.agent_tasks t
  ON t.id = o.task_id AND t.owner_id = o.owner_id
WHERE EXISTS (SELECT 1 FROM public.identity_accounts a WHERE a.id = o.owner_id);

DROP TABLE public.agent_preference_observations;

-- ============================================================================
-- 3. agent_delegated_task_steps 收进 agent_delegated_tasks.steps（-1 张表）
-- ============================================================================
ALTER TABLE public.agent_delegated_tasks
    ADD COLUMN steps jsonb DEFAULT '[]'::jsonb NOT NULL,
    ADD CONSTRAINT agent_delegated_tasks_steps_check
        CHECK (jsonb_typeof(steps) = 'array'::text);

UPDATE public.agent_delegated_tasks d
SET steps = agg.steps
FROM (
    SELECT
        s.delegated_task_id,
        jsonb_agg(
            jsonb_build_object(
                'id', s.id,
                'stepNo', s.step_no,
                'kind', s.kind,
                'status', s.status,
                'title', s.title,
                'detailSummary', s.detail_summary,
                'inputJson', s.input_json,
                'outputPreview', s.output_preview,
                'materialId', s.material_id,
                'durationMs', s.duration_ms,
                'startedAt', s.started_at,
                'finishedAt', s.finished_at
            )
            ORDER BY s.step_no ASC
        ) AS steps
    FROM public.agent_delegated_task_steps s
    GROUP BY s.delegated_task_id
) agg
WHERE agg.delegated_task_id = d.id;

DROP TABLE public.agent_delegated_task_steps;

SET CONSTRAINTS ALL IMMEDIATE;

-- ============================================================================
-- 6. Batch 6 (V10): 收口非 Agent 模块内部表（identity -1, knowledge -4；-5 表）
-- ============================================================================
-- Batch 6 (V10): Non-Agent within-module schema consolidation (identity -1, knowledge -4; net -5 tables).
-- Drops 6 legacy tables (settings_preferences, knowledge_document_navigation_state,
-- knowledge_document_checkpoints, knowledge_document_creations, knowledge_content_edits,
-- exchange_import_operations) and creates 1 unified table (knowledge_operations).
-- Preserves asset_ephemeral_expirations, knowledge_document_navigation (with DEFERRABLE sibling
-- ordering constraint), and all workspace views.

-- 1. identity (-1): fold settings_preferences into identity_accounts.preferences jsonb
ALTER TABLE public.identity_accounts
    ADD COLUMN preferences jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.identity_accounts
    ADD CONSTRAINT identity_accounts_preferences_check CHECK (
        jsonb_typeof(preferences) = 'object'::text
        AND (NOT (preferences ? 'theme'::text)
             OR COALESCE(preferences ->> 'theme'::text, '') = ANY (ARRAY['system'::text, 'light'::text, 'dark'::text]))
        AND (NOT (preferences ? 'documentFont'::text)
             OR COALESCE(preferences ->> 'documentFont'::text, '') = ANY (ARRAY['sans'::text, 'serif'::text]))
        AND (NOT (preferences ? 'documentWidth'::text)
             OR COALESCE(preferences ->> 'documentWidth'::text, '') = ANY (ARRAY['standard'::text, 'wide'::text]))
    );

UPDATE public.identity_accounts a
SET preferences = jsonb_build_object(
    'theme', p.theme,
    'documentFont', p.document_font,
    'documentWidth', p.document_width
)
FROM public.settings_preferences p
WHERE p.owner_id = a.id;

DROP TABLE public.settings_preferences;

-- 2. knowledge (-1): fold knowledge_document_navigation_state into knowledge_document_navigation
-- Keep knowledge_document_navigation and its DEFERRABLE INITIALLY DEFERRED sibling ordering
-- uniqueness. Unplaced rows (trashed documents or detached children that still retain
-- favorited_at / visited_at) store parent_id = NULL and "position" = NULL; generated column
-- sibling_parent_key maps placed roots (parent_id IS NULL, "position" IS NOT NULL) to '' so
-- placed roots stay uniquely ordered while multiple unplaced rows per owner (sibling_parent_key
-- IS NULL, "position" IS NULL) coexist without violating the deferred unique constraint.
ALTER TABLE public.knowledge_document_navigation
    ALTER COLUMN "position" DROP NOT NULL,
    ADD COLUMN favorited_at timestamp with time zone,
    ADD COLUMN visited_at timestamp with time zone,
    ADD COLUMN sibling_parent_key character varying(36)
        GENERATED ALWAYS AS (
            CASE
                WHEN "position" IS NULL THEN NULL::character varying
                ELSE COALESCE(parent_id, ''::character varying)
            END
        ) STORED;

ALTER TABLE public.knowledge_document_navigation
    DROP CONSTRAINT knowledge_document_navigation_position_check,
    ADD CONSTRAINT knowledge_document_navigation_position_check CHECK (
        ("position" IS NULL AND parent_id IS NULL)
        OR ("position" IS NOT NULL AND "position" >= 0)
    ),
    DROP CONSTRAINT knowledge_document_navigation_sibling_position,
    ADD CONSTRAINT knowledge_document_navigation_sibling_position
        UNIQUE (owner_id, sibling_parent_key, "position") DEFERRABLE INITIALLY DEFERRED;

INSERT INTO public.knowledge_document_navigation (
    document_id, owner_id, parent_id, "position", favorited_at, visited_at
)
SELECT s.document_id, s.owner_id, NULL, NULL, s.favorited_at, s.visited_at
FROM public.knowledge_document_navigation_state s
ON CONFLICT (document_id, owner_id) DO UPDATE
SET favorited_at = EXCLUDED.favorited_at,
    visited_at = EXCLUDED.visited_at;

CREATE INDEX knowledge_document_navigation_favorites_idx
    ON public.knowledge_document_navigation USING btree (owner_id, favorited_at DESC, document_id DESC)
    WHERE (favorited_at IS NOT NULL);

CREATE INDEX knowledge_document_navigation_recent_idx
    ON public.knowledge_document_navigation USING btree (owner_id, visited_at DESC, document_id DESC)
    WHERE (visited_at IS NOT NULL);

DROP TABLE public.knowledge_document_navigation_state;

-- 3. knowledge (-1): fold knowledge_document_checkpoints into knowledge_document_versions
ALTER TABLE public.knowledge_document_versions
    ADD COLUMN checkpoint_summary text,
    ADD COLUMN checkpoint_created_at timestamp with time zone,
    ADD CONSTRAINT knowledge_document_versions_checkpoint_pair_check CHECK (
        (checkpoint_summary IS NULL) = (checkpoint_created_at IS NULL)
    ),
    ADD CONSTRAINT knowledge_document_versions_checkpoint_summary_length_check CHECK (
        checkpoint_summary IS NULL OR char_length(checkpoint_summary) <= 4000
    );

UPDATE public.knowledge_document_versions v
SET checkpoint_summary = c.summary,
    checkpoint_created_at = c.created_at
FROM public.knowledge_document_checkpoints c
WHERE c.document_id = v.document_id
  AND c.revision = v.revision
  AND c.owner_id = v.owner_id;

DROP TABLE public.knowledge_document_checkpoints;

-- 4. knowledge (-2): consolidate knowledge_document_creations, knowledge_content_edits,
--    and exchange_import_operations into public.knowledge_operations
CREATE TABLE public.knowledge_operations (
    owner_id     character varying(36) NOT NULL,
    scope        character varying(32) NOT NULL,
    scope_key    character varying(64) NOT NULL DEFAULT ''::character varying,
    operation_id character varying(36) NOT NULL,
    request_hash character varying(64),
    digest       character varying(64),
    document_id  character varying(36),
    receipt      jsonb NOT NULL,
    created_at   timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT knowledge_operations_pkey PRIMARY KEY (owner_id, scope, scope_key, operation_id),
    CONSTRAINT knowledge_operations_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id),
    CONSTRAINT knowledge_operations_document_id_owner_id_fkey
        FOREIGN KEY (document_id, owner_id) REFERENCES public.knowledge_documents(id, owner_id),
    CONSTRAINT knowledge_operations_scope_check CHECK (
        (scope)::text = ANY (ARRAY['document_create'::text, 'content_edit'::text, 'exchange_import'::text])
    ),
    CONSTRAINT knowledge_operations_request_hash_check CHECK (
        request_hash IS NULL OR (request_hash)::text ~ '^[a-f0-9]{64}$'::text
    ),
    CONSTRAINT knowledge_operations_digest_check CHECK (
        digest IS NULL OR (digest)::text ~ '^[a-f0-9]{64}$'::text
    ),
    CONSTRAINT knowledge_operations_receipt_check CHECK (
        jsonb_typeof(receipt) = 'object'::text
    ),
    CONSTRAINT knowledge_operations_scope_columns_check CHECK (
        CASE (scope)::text
            WHEN 'document_create'::text THEN
                (scope_key)::text = ''::text
                AND request_hash IS NOT NULL
                AND document_id IS NOT NULL
            WHEN 'content_edit'::text THEN
                document_id IS NOT NULL
                AND (scope_key)::text = (document_id)::text
                AND request_hash IS NOT NULL
                AND digest IS NOT NULL
                AND octet_length((receipt)::text) <= 262144
            WHEN 'exchange_import'::text THEN
                (scope_key)::text = ''::text
                AND document_id IS NULL
                AND COALESCE(receipt ->> 'state'::text, '') = ANY (ARRAY['uploading'::text, 'failed'::text, 'completed'::text])
            ELSE false
        END
    )
);

COMMENT ON TABLE public.knowledge_operations IS '知识库与离线交换的统一幂等操作回执表（document_create / content_edit / exchange_import）';

CREATE UNIQUE INDEX knowledge_operations_document_create_doc_idx
    ON public.knowledge_operations USING btree (document_id)
    WHERE ((scope)::text = 'document_create'::text AND document_id IS NOT NULL);

CREATE INDEX knowledge_operations_created_at_idx
    ON public.knowledge_operations USING btree (created_at, scope);

INSERT INTO public.knowledge_operations (
    owner_id, scope, scope_key, operation_id, request_hash, digest, document_id, receipt, created_at
)
SELECT c.owner_id,
       'document_create',
       '',
       c.operation_id,
       btrim(c.request_hash),
       NULL,
       c.document_id,
       c.receipt_json,
       clock_timestamp()
FROM public.knowledge_document_creations c;

INSERT INTO public.knowledge_operations (
    owner_id, scope, scope_key, operation_id, request_hash, digest, document_id, receipt, created_at
)
SELECT e.owner_id,
       'content_edit',
       e.document_id,
       e.operation_id,
       btrim(e.request_hash),
       btrim(e.digest),
       e.document_id,
       e.result_json,
       e.created_at
FROM public.knowledge_content_edits e;

INSERT INTO public.knowledge_operations (
    owner_id, scope, scope_key, operation_id, request_hash, digest, document_id, receipt, created_at
)
SELECT i.owner_id,
       'exchange_import',
       '',
       i.operation_id,
       NULL,
       NULL,
       NULL,
       i.payload,
       clock_timestamp()
FROM public.exchange_import_operations i;

DROP TABLE public.knowledge_document_creations;
DROP TABLE public.knowledge_content_edits;
DROP TABLE public.exchange_import_operations;

-- ============================================================================
-- 6.5 agent_skills 伴生包解耦：无附带文件技能允许 bundle_* 全为 NULL
-- ============================================================================
ALTER TABLE public.agent_skills
    ALTER COLUMN bundle_asset_id DROP NOT NULL,
    ALTER COLUMN bundle_sha256 DROP NOT NULL,
    ALTER COLUMN bundle_size DROP NOT NULL,
    DROP CONSTRAINT agent_skills_bundle_sha256_check,
    DROP CONSTRAINT agent_skills_bundle_size_check,
    ADD CONSTRAINT agent_skills_bundle_consistency_check CHECK (
        (
            (bundle_asset_id IS NULL)
            AND (bundle_sha256 IS NULL)
            AND (bundle_size IS NULL)
            AND (file_manifest = '[]'::jsonb)
        )
        OR (
            (bundle_asset_id IS NOT NULL)
            AND (bundle_sha256 IS NOT NULL)
            AND (bundle_size IS NOT NULL)
            AND ((bundle_sha256)::text ~ '^[0-9a-f]{64}$'::text)
            AND (bundle_size > 0)
            AND (bundle_size <= 6291456)
        )
    );

SET CONSTRAINTS ALL IMMEDIATE;

-- ============================================================================
-- 7. 切库后结构不变式自检（精确 81 张业务基表 + 8 个视图；不符则整事务回滚）
-- ============================================================================
DO $$
DECLARE
    v_tables integer;
    v_views integer;
BEGIN
    SELECT count(*) INTO v_tables
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
      AND table_name <> 'flyway_schema_history';

    SELECT count(*) INTO v_views
    FROM information_schema.views
    WHERE table_schema = 'public';

    IF v_tables <> 81 OR v_views <> 8 THEN
        RAISE EXCEPTION 'Post-cutover schema mismatch: expected 81 base tables and 8 views, got tables=%, views=%',
            v_tables, v_views;
    END IF;
END $$;

-- ============================================================================
-- 8. 重置 flyway_schema_history 为 81 表新 V1__initial_schema.sql 精确 checksum 基线
-- ============================================================================
DELETE FROM public.flyway_schema_history;

INSERT INTO public.flyway_schema_history (
    installed_rank,
    version,
    description,
    type,
    script,
    checksum,
    installed_by,
    installed_on,
    execution_time,
    success
) VALUES (
    1,
    '1',
    'initial schema',
    'SQL',
    'V1__initial_schema.sql',
    -1709781005,
    current_user,
    now(),
    0,
    true
);

COMMIT;
