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
