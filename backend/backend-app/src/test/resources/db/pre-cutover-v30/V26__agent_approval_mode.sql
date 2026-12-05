-- Agent 默认审批与 Bypass 免审批模式：账号默认设置、会话模式覆盖、任务冻结校验与自动应用审计

CREATE TABLE public.agent_approval_settings (
    owner_id character varying(64) NOT NULL,
    default_mode character varying(16) DEFAULT 'default'::character varying NOT NULL,
    revision bigint DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_approval_settings_pkey PRIMARY KEY (owner_id),
    CONSTRAINT agent_approval_settings_mode_check CHECK (((default_mode)::text = ANY (ARRAY[('default'::character varying)::text, ('bypass'::character varying)::text]))),
    CONSTRAINT agent_approval_settings_revision_check CHECK ((revision >= 0))
);

CREATE TABLE public.agent_approval_settings_operations (
    owner_id character varying(64) NOT NULL,
    operation_id character varying(36) NOT NULL,
    request_fingerprint text NOT NULL,
    receipt jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_approval_settings_operations_pkey PRIMARY KEY (owner_id, operation_id)
);

ALTER TABLE public.agent_conversations
    ADD COLUMN approval_mode character varying(16) DEFAULT 'default'::character varying NOT NULL,
    ADD COLUMN initial_approval_mode character varying(16),
    ADD CONSTRAINT agent_conversations_approval_mode_check CHECK (((approval_mode)::text = ANY (ARRAY[('default'::character varying)::text, ('bypass'::character varying)::text]))),
    ADD CONSTRAINT agent_conversations_initial_approval_mode_check CHECK (((initial_approval_mode IS NULL) OR ((initial_approval_mode)::text = ANY (ARRAY[('default'::character varying)::text, ('bypass'::character varying)::text]))));

ALTER TABLE public.agent_tasks
    ADD COLUMN expected_approval_mode character varying(16),
    ADD CONSTRAINT agent_tasks_expected_approval_mode_check CHECK (((expected_approval_mode IS NULL) OR ((expected_approval_mode)::text = ANY (ARRAY[('default'::character varying)::text, ('bypass'::character varying)::text]))));

ALTER TABLE public.agent_proposals
    ADD COLUMN auto_approved boolean DEFAULT false NOT NULL;

ALTER TABLE public.agent_events
    DROP CONSTRAINT agent_events_kind_check,
    ADD CONSTRAINT agent_events_kind_check CHECK (((kind)::text = ANY (ARRAY[
        ('message'::character varying)::text,
        ('delivery'::character varying)::text,
        ('task'::character varying)::text,
        ('message_delta'::character varying)::text,
        ('message_closed'::character varying)::text,
        ('thinking_delta'::character varying)::text,
        ('result'::character varying)::text,
        ('error'::character varying)::text,
        ('activity'::character varying)::text,
        ('approval'::character varying)::text,
        ('sandbox_state'::character varying)::text,
        ('workspace_checkpointed'::character varying)::text,
        ('workspace_output'::character varying)::text,
        ('sandbox_command'::character varying)::text,
        ('schedule_changed'::character varying)::text,
        ('approval_mode_changed'::character varying)::text
    ])));
