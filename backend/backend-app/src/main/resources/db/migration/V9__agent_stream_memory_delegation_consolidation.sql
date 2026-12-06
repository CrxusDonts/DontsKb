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
