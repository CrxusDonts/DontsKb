-- 增量迁移 V6：Agent 沙箱通用工作台（可控联网、工作区自动产物、会话热保活、终端/产物事件）。
-- 绝不修改 V1__initial_schema.sql 及已应用迁移 V2–V5。

ALTER TABLE public.agent_tool_service_versions
    ADD COLUMN allow_internet boolean DEFAULT false NOT NULL,
    ADD CONSTRAINT agent_tool_service_versions_allow_internet_check
        CHECK ((((provider)::text <> 'tavily'::text) OR (NOT allow_internet)));

CREATE TABLE public.agent_workspace_outputs (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    sandbox_run_id character varying(36) NOT NULL,
    relative_path character varying(256) NOT NULL,
    workspace_path character varying(256) NOT NULL,
    role character varying(16) NOT NULL,
    file_name character varying(255) NOT NULL,
    content_type character varying(127) NOT NULL,
    size bigint NOT NULL,
    sha256 character varying(64) NOT NULL,
    asset_id character varying(36) NOT NULL,
    source_kind character varying(16) NOT NULL,
    promoted_code_artifact_id character varying(36),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_workspace_outputs_pkey PRIMARY KEY (id),
    CONSTRAINT agent_workspace_outputs_task_path_key UNIQUE (task_id, goal_revision, relative_path),
    CONSTRAINT agent_workspace_outputs_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_workspace_outputs_size_check CHECK (((size >= 0) AND (size <= 6291456))),
    CONSTRAINT agent_workspace_outputs_role_check CHECK (((role)::text = ANY ((ARRAY['output'::character varying, 'source'::character varying])::text[]))),
    CONSTRAINT agent_workspace_outputs_source_kind_check CHECK (((source_kind)::text = ANY ((ARRAY['auto_scan'::character varying, 'explicit'::character varying])::text[]))),
    CONSTRAINT agent_workspace_outputs_task_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id),
    CONSTRAINT agent_workspace_outputs_asset_fkey FOREIGN KEY (asset_id, owner_id) REFERENCES public.assets(id, owner_id)
);

CREATE INDEX agent_workspace_outputs_task_idx
    ON public.agent_workspace_outputs USING btree (owner_id, task_id, goal_revision, updated_at DESC);

ALTER TABLE public.agent_sandbox_runs
    ADD COLUMN conversation_id character varying(36),
    ADD COLUMN idle_until timestamp with time zone,
    ADD COLUMN allow_internet boolean DEFAULT false NOT NULL;

UPDATE public.agent_sandbox_runs s
SET conversation_id = t.conversation_id
FROM public.agent_tasks t
WHERE t.id = s.task_id
  AND s.conversation_id IS NULL;

ALTER TABLE public.agent_sandbox_runs
    DROP CONSTRAINT agent_sandbox_runs_status_check,
    ADD CONSTRAINT agent_sandbox_runs_status_check
        CHECK (((status)::text = ANY ((ARRAY[
            'creating'::character varying,
            'running'::character varying,
            'idle'::character varying,
            'closing'::character varying,
            'unknown'::character varying,
            'closed'::character varying,
            'failed'::character varying
        ])::text[])));

DROP INDEX public.agent_sandbox_owner_slot;
CREATE UNIQUE INDEX agent_sandbox_owner_slot
    ON public.agent_sandbox_runs USING btree (owner_id)
    WHERE ((status)::text = ANY ((ARRAY[
        'creating'::character varying,
        'running'::character varying,
        'idle'::character varying,
        'closing'::character varying,
        'unknown'::character varying
    ])::text[]));

DROP INDEX public.agent_sandbox_cleanup;
CREATE INDEX agent_sandbox_cleanup
    ON public.agent_sandbox_runs USING btree (updated_at)
    WHERE ((status)::text = ANY ((ARRAY[
        'creating'::character varying,
        'running'::character varying,
        'idle'::character varying,
        'closing'::character varying,
        'unknown'::character varying
    ])::text[]));

CREATE INDEX agent_sandbox_idle_lookup
    ON public.agent_sandbox_runs USING btree (owner_id, conversation_id)
    WHERE ((status)::text = 'idle'::text);

ALTER TABLE public.agent_events
    DROP CONSTRAINT agent_events_kind_check,
    ADD CONSTRAINT agent_events_kind_check
        CHECK (((kind)::text = ANY ((ARRAY[
            'task'::character varying,
            'message_delta'::character varying,
            'message_closed'::character varying,
            'thinking_delta'::character varying,
            'result'::character varying,
            'error'::character varying,
            'activity'::character varying,
            'approval'::character varying,
            'sandbox_state'::character varying,
            'code_artifact_ready'::character varying,
            'code_artifact_failed'::character varying,
            'workspace_checkpointed'::character varying,
            'workspace_output'::character varying,
            'sandbox_command'::character varying
        ])::text[])));
