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
