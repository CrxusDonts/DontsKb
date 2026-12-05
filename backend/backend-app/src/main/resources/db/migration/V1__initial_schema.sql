-- DontsBackend initial schema, PostgreSQL 17.
-- Consolidated on 2026-12-06 from the verified final schema of V1–V30 + Agent Harness v3
-- (adding agent_tasks.activated_skills and dropping 14 obsolete candidate/artifact/research/ask/correction tables).
-- Fresh empty databases only; Flyway owns its history table. Future changes start at V2.
-- No account, credential or business data is bundled in this baseline (except the singleton agent_memory_review_backfill cursor row).

-- Name: pg_trgm; Type: EXTENSION; Schema: -; Owner: -

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

-- Name: agent_task_materials; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_task_materials (
    id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    document_id character varying(36),
    title text NOT NULL,
    revision bigint NOT NULL,
    sha256 character varying(64) NOT NULL,
    characters integer NOT NULL,
    byte_size integer NOT NULL,
    read_characters integer DEFAULT 0 NOT NULL,
    body text,
    asset_id character varying(36),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    capture_id character varying(36),
    external_source character varying(300),
    last_touched_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    card_json jsonb,
    CONSTRAINT agent_material_source CHECK ((num_nonnulls(document_id, capture_id, external_source) = 1)),
    CONSTRAINT agent_task_materials_body_check CHECK ((octet_length(body) <=
CASE
    WHEN (((external_source)::text ~~ 'tavily:extract:%'::text) OR ((external_source)::text ~~ 'tavily:crawl:%'::text)) THEN 1048576
    ELSE 65536
END)),
    CONSTRAINT agent_task_materials_byte_size_check CHECK (((byte_size >= 0) AND (byte_size <=
CASE
    WHEN (((external_source)::text ~~ 'tavily:extract:%'::text) OR ((external_source)::text ~~ 'tavily:crawl:%'::text)) THEN 1048576
    ELSE 65536
END))),
    CONSTRAINT agent_task_materials_characters_check CHECK ((characters >= 0)),
    CONSTRAINT agent_task_materials_check CHECK (((read_characters >= 0) AND (read_characters <= characters))),
    CONSTRAINT agent_task_materials_check1 CHECK (((body IS NULL) <> (asset_id IS NULL)))
);

-- Name: agent_workspace_outputs; Type: TABLE; Schema: public; Owner: -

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
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    parent_output_id character varying(36),
    CONSTRAINT agent_workspace_outputs_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_workspace_outputs_role_check CHECK (((role)::text = ANY (ARRAY[('output'::character varying)::text, ('source'::character varying)::text]))),
    CONSTRAINT agent_workspace_outputs_size_check CHECK (((size >= 0) AND (size <= 6291456))),
    CONSTRAINT agent_workspace_outputs_source_kind_check CHECK (((source_kind)::text = ANY (ARRAY[('auto_scan'::character varying)::text, ('explicit'::character varying)::text]))),
    CONSTRAINT agent_workspace_outputs_version_check CHECK ((version > 0))
);

-- Name: agent_approval_settings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_approval_settings (
    owner_id character varying(64) NOT NULL,
    default_mode character varying(16) DEFAULT 'default'::character varying NOT NULL,
    revision bigint DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_approval_settings_mode_check CHECK (((default_mode)::text = ANY (ARRAY[('default'::character varying)::text, ('bypass'::character varying)::text]))),
    CONSTRAINT agent_approval_settings_revision_check CHECK ((revision >= 0))
);

-- Name: agent_approval_settings_operations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_approval_settings_operations (
    owner_id character varying(64) NOT NULL,
    operation_id character varying(36) NOT NULL,
    request_fingerprint text NOT NULL,
    receipt jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: agent_capture_grants; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_capture_grants (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    session_digest character varying(64) NOT NULL,
    action character varying(32) NOT NULL,
    resource_scope character varying(32) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT agent_capture_grants_action_check CHECK (((action)::text = 'create_capture_note'::text)),
    CONSTRAINT agent_capture_grants_check CHECK (((expires_at > created_at) AND (expires_at <= (created_at + '01:00:00'::interval)))),
    CONSTRAINT agent_capture_grants_resource_scope_check CHECK (((resource_scope)::text = 'new-inbox-text'::text))
);

-- Name: agent_conversation_compactions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_conversation_compactions (
    id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    request_hash character varying(64) NOT NULL,
    anchor_task_id character varying(36),
    anchor_created_at timestamp with time zone NOT NULL,
    compacted_turns integer NOT NULL,
    source_chars integer NOT NULL,
    summary_chars integer NOT NULL,
    instruction character varying(500),
    summary_text text NOT NULL,
    message_id character varying(36) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_conversation_compactions_compacted_turns_check CHECK ((compacted_turns >= 1)),
    CONSTRAINT agent_conversation_compactions_source_chars_check CHECK ((source_chars >= 0)),
    CONSTRAINT agent_conversation_compactions_summary_chars_check CHECK ((summary_chars >= 1)),
    CONSTRAINT agent_conversation_compactions_summary_text_check CHECK ((octet_length(summary_text) <= 65536))
);

-- Name: agent_conversation_document_reads; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_conversation_document_reads (
    owner_id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    document_id character varying(36) NOT NULL,
    title text NOT NULL,
    revision bigint NOT NULL,
    touched_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

-- Name: agent_conversation_messages; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_conversation_messages (
    id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36),
    role character varying(16) NOT NULL,
    kind character varying(24) NOT NULL,
    content text NOT NULL,
    action character varying(16),
    target_task_id character varying(36),
    target_goal_revision bigint,
    linked_task_id character varying(36),
    references_json jsonb DEFAULT '[]'::jsonb NOT NULL,
    request_fingerprint character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_references jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT agent_conversation_messages_action_check CHECK (((action IS NULL) OR ((action)::text = ANY (ARRAY[('auto'::character varying)::text, ('new_task'::character varying)::text, ('steer'::character varying)::text, ('resume'::character varying)::text, ('status_query'::character varying)::text])))),
    CONSTRAINT agent_conversation_messages_content_check CHECK ((octet_length(content) <= 65536)),
    CONSTRAINT agent_conversation_messages_kind_check CHECK (((kind)::text = ANY ((ARRAY['user_input'::character varying, 'status_reply'::character varying, 'compaction_summary'::character varying])::text[]))),
    CONSTRAINT agent_conversation_messages_refs_check CHECK ((jsonb_typeof(references_json) = 'array'::text)),
    CONSTRAINT agent_conversation_messages_role_check CHECK (((role)::text = ANY ((ARRAY['user'::character varying, 'assistant'::character varying, 'system'::character varying])::text[]))),
    CONSTRAINT agent_conversation_messages_sent_references_check CHECK ((jsonb_typeof(sent_references) = 'array'::text)),
    CONSTRAINT agent_conversation_messages_target_rev_check CHECK (((target_goal_revision IS NULL) OR (target_goal_revision > 0)))
);

-- Name: agent_conversation_model_operations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_conversation_model_operations (
    conversation_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    receipt jsonb NOT NULL
);

-- Name: agent_conversation_model_selections; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_conversation_model_selections (
    conversation_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    revision bigint NOT NULL,
    selection jsonb NOT NULL,
    CONSTRAINT agent_conversation_model_selections_revision_check CHECK ((revision > 0))
);

-- Name: agent_conversation_references; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_conversation_references (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    ref_type character varying(16) NOT NULL,
    object_key character varying(128) NOT NULL,
    source_task_id character varying(36),
    goal_revision bigint DEFAULT 0 NOT NULL,
    version_label character varying(64),
    title character varying(300) NOT NULL,
    status character varying(32),
    ref_json jsonb NOT NULL,
    touched_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT agent_conversation_references_goal_rev_check CHECK ((goal_revision >= 0)),
    CONSTRAINT agent_conversation_references_ref_json_check CHECK ((jsonb_typeof(ref_json) = 'object'::text)),
    CONSTRAINT agent_conversation_references_type_check CHECK (((ref_type)::text = ANY (ARRAY[('material'::character varying)::text, ('document'::character varying)::text, ('capture'::character varying)::text, ('output'::character varying)::text, ('proposal'::character varying)::text, ('task'::character varying)::text])))
);

-- Name: agent_conversations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_conversations (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    title character varying(200) NOT NULL,
    sequence bigint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    initial_model_selection jsonb,
    title_manually_set boolean DEFAULT false NOT NULL,
    fork_origin jsonb,
    approval_mode character varying(16) DEFAULT 'default'::character varying NOT NULL,
    initial_approval_mode character varying(16),
    reasoning_effort character varying(16),
    initial_reasoning_effort character varying(16),
    CONSTRAINT agent_conversations_approval_mode_check CHECK (((approval_mode)::text = ANY (ARRAY[('default'::character varying)::text, ('bypass'::character varying)::text]))),
    CONSTRAINT agent_conversations_initial_approval_mode_check CHECK (((initial_approval_mode IS NULL) OR ((initial_approval_mode)::text = ANY (ARRAY[('default'::character varying)::text, ('bypass'::character varying)::text])))),
    CONSTRAINT agent_conversations_initial_reasoning_effort_check CHECK (((initial_reasoning_effort IS NULL) OR ((initial_reasoning_effort)::text = ANY ((ARRAY['none'::character varying, 'minimal'::character varying, 'low'::character varying, 'medium'::character varying, 'high'::character varying, 'xhigh'::character varying, 'max'::character varying])::text[])))),
    CONSTRAINT agent_conversations_reasoning_effort_check CHECK (((reasoning_effort IS NULL) OR ((reasoning_effort)::text = ANY ((ARRAY['none'::character varying, 'minimal'::character varying, 'low'::character varying, 'medium'::character varying, 'high'::character varying, 'xhigh'::character varying, 'max'::character varying])::text[])))),
    CONSTRAINT agent_conversations_sequence_check CHECK ((sequence >= 0))
);

-- Name: COLUMN agent_conversations.title_manually_set; Type: COMMENT; Schema: public; Owner: -

COMMENT ON COLUMN public.agent_conversations.title_manually_set IS '用户已手动命名，首次活动不再自动设置标题';

-- Name: agent_delegated_task_steps; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_delegated_task_steps (
    id character varying(36) NOT NULL,
    delegated_task_id character varying(36) NOT NULL,
    parent_task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    step_no integer NOT NULL,
    kind character varying(24) NOT NULL,
    status character varying(16) NOT NULL,
    title character varying(200) NOT NULL,
    detail_summary text,
    input_json text,
    output_preview text,
    material_id character varying(36),
    duration_ms integer,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT agent_delegated_task_steps_duration_ms_check CHECK (((duration_ms IS NULL) OR (duration_ms >= 0))),
    CONSTRAINT agent_delegated_task_steps_kind_check CHECK (((kind)::text = ANY ((ARRAY['thinking'::character varying, 'tool_call'::character varying, 'error'::character varying])::text[]))),
    CONSTRAINT agent_delegated_task_steps_status_check CHECK (((status)::text = ANY ((ARRAY['running'::character varying, 'completed'::character varying, 'failed'::character varying, 'cancelled'::character varying])::text[]))),
    CONSTRAINT agent_delegated_task_steps_step_no_check CHECK ((step_no >= 1)),
    CONSTRAINT agent_delegated_task_steps_title_check CHECK (((char_length((title)::text) >= 1) AND (char_length((title)::text) <= 200)))
);

-- Name: agent_delegated_tasks; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_delegated_tasks (
    id character varying(36) NOT NULL,
    parent_task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    run_id character varying(36) NOT NULL,
    ordinal smallint NOT NULL,
    fingerprint character varying(64) NOT NULL,
    goal text NOT NULL,
    status character varying(16) NOT NULL,
    summary text,
    role character varying(40),
    context_text text,
    current_activity character varying(200),
    iteration_count smallint DEFAULT 0 NOT NULL,
    max_iterations smallint DEFAULT 12 NOT NULL,
    tool_call_count smallint DEFAULT 0 NOT NULL,
    trace_version integer DEFAULT 0 NOT NULL,
    error_code character varying(48),
    error_message character varying(500),
    error_diagnostic character varying(500),
    truncated boolean DEFAULT false NOT NULL,
    full_result_ref character varying(36),
    full_result_chars integer,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    duration_ms integer,
    CONSTRAINT agent_delegated_tasks_duration_ms_check CHECK (((duration_ms IS NULL) OR (duration_ms >= 0))),
    CONSTRAINT agent_delegated_tasks_fingerprint_check CHECK (((fingerprint)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT agent_delegated_tasks_full_result_chars_check CHECK (((full_result_chars IS NULL) OR (full_result_chars >= 0))),
    CONSTRAINT agent_delegated_tasks_goal_check CHECK (((char_length(goal) >= 1) AND (char_length(goal) <= 2000))),
    CONSTRAINT agent_delegated_tasks_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_delegated_tasks_iteration_count_check CHECK ((iteration_count >= 0)),
    CONSTRAINT agent_delegated_tasks_max_iterations_check CHECK ((max_iterations >= 1)),
    CONSTRAINT agent_delegated_tasks_ordinal_check CHECK (((ordinal >= 1) AND (ordinal <= 24))),
    CONSTRAINT agent_delegated_tasks_status_check CHECK (((status)::text = ANY ((ARRAY['running'::character varying, 'succeeded'::character varying, 'failed'::character varying, 'cancelled'::character varying])::text[]))),
    CONSTRAINT agent_delegated_tasks_summary_check CHECK ((char_length(summary) <= 4000)),
    CONSTRAINT agent_delegated_tasks_tool_call_count_check CHECK ((tool_call_count >= 0)),
    CONSTRAINT agent_delegated_tasks_trace_version_check CHECK ((trace_version >= 0))
);

-- Name: agent_delegation_calls; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_delegation_calls (
    parent_task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    call_id character varying(200) NOT NULL,
    fingerprint character varying(64) NOT NULL,
    child_ids jsonb NOT NULL,
    CONSTRAINT agent_delegation_calls_child_ids_check CHECK (((jsonb_typeof(child_ids) = 'array'::text) AND ((jsonb_array_length(child_ids) >= 1) AND (jsonb_array_length(child_ids) <= 3)))),
    CONSTRAINT agent_delegation_calls_fingerprint_check CHECK (((fingerprint)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT agent_delegation_calls_goal_revision_check CHECK ((goal_revision > 0))
);

-- Name: agent_events; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_events (
    event_id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    task_id character varying(36),
    sequence bigint NOT NULL,
    kind character varying(24) NOT NULL,
    payload jsonb NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone,
    CONSTRAINT agent_events_kind_check CHECK (((kind)::text = ANY (ARRAY[('message'::character varying)::text, ('delivery'::character varying)::text, ('task'::character varying)::text, ('message_delta'::character varying)::text, ('message_closed'::character varying)::text, ('thinking_delta'::character varying)::text, ('result'::character varying)::text, ('error'::character varying)::text, ('activity'::character varying)::text, ('approval'::character varying)::text, ('sandbox_state'::character varying)::text, ('workspace_checkpointed'::character varying)::text, ('workspace_output'::character varying)::text, ('sandbox_command'::character varying)::text, ('schedule_changed'::character varying)::text, ('approval_mode_changed'::character varying)::text, ('reasoning_effort_changed'::character varying)::text]))),
    CONSTRAINT agent_events_sequence_check CHECK ((sequence > 0))
);

-- Name: agent_execution_items; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_execution_items (
    id character varying(36) NOT NULL,
    ordinal bigint NOT NULL,
    task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    run_id character varying(36) NOT NULL,
    fencing bigint NOT NULL,
    goal_revision bigint NOT NULL,
    call_id character varying(200) NOT NULL,
    kind character varying(16) NOT NULL,
    revision integer NOT NULL,
    summary jsonb NOT NULL,
    payload jsonb NOT NULL,
    CONSTRAINT agent_execution_items_kind_check CHECK (((kind)::text = ANY ((ARRAY['tool'::character varying, 'message'::character varying, 'compaction'::character varying])::text[]))),
    CONSTRAINT agent_execution_items_payload_check CHECK ((octet_length((payload)::text) <= 262144)),
    CONSTRAINT agent_execution_items_revision_check CHECK ((revision > 0)),
    CONSTRAINT agent_execution_items_summary_check CHECK ((octet_length((summary)::text) <= 16384))
);

-- Name: agent_execution_items_ordinal_seq; Type: SEQUENCE; Schema: public; Owner: -

ALTER TABLE public.agent_execution_items ALTER COLUMN ordinal ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.agent_execution_items_ordinal_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- Name: agent_execution_policies; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_execution_policies (
    task_id character varying(64) NOT NULL,
    owner_id character varying(64) NOT NULL,
    budget_epoch integer NOT NULL,
    snapshot jsonb NOT NULL,
    CONSTRAINT agent_execution_policies_budget_epoch_check CHECK ((budget_epoch > 0))
);

-- Name: agent_execution_results; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_execution_results (
    ref character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    call_id character varying(200) NOT NULL,
    sha256 character varying(64) NOT NULL,
    byte_length integer NOT NULL,
    inline_bytes bytea,
    temporary_id character varying(36),
    expires_at timestamp with time zone NOT NULL,
    chunk_hashes text,
    CONSTRAINT agent_execution_results_byte_length_check CHECK ((byte_length >= 0)),
    CONSTRAINT agent_execution_results_check CHECK (((inline_bytes IS NOT NULL) <> (temporary_id IS NOT NULL))),
    CONSTRAINT agent_execution_results_chunk_hashes_check CHECK (((temporary_id IS NULL) OR (chunk_hashes IS NOT NULL))),
    CONSTRAINT agent_execution_results_goal_revision_check CHECK ((goal_revision > 0))
);

-- Name: agent_execution_settings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_execution_settings (
    owner_id character varying(64) NOT NULL,
    revision bigint NOT NULL,
    requested jsonb NOT NULL
);

-- Name: agent_execution_settings_operations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_execution_settings_operations (
    owner_id character varying(64) NOT NULL,
    operation_id character varying(36) NOT NULL,
    receipt jsonb NOT NULL
);

-- Name: agent_external_operations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_external_operations (
    proposal_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    connection_id character varying(36) NOT NULL,
    session_digest character varying(64) NOT NULL,
    status character varying(24) NOT NULL,
    mode character varying(12) DEFAULT 'write'::character varying NOT NULL,
    fencing bigint DEFAULT 0 NOT NULL,
    lease_until timestamp with time zone,
    receipt jsonb,
    attempts integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    verification_requests integer DEFAULT 0 NOT NULL,
    verification_millis bigint DEFAULT 0 NOT NULL,
    write_started_at timestamp with time zone,
    write_reserved_millis bigint DEFAULT 0 NOT NULL,
    write_settled boolean DEFAULT false NOT NULL,
    CONSTRAINT agent_external_operations_attempts_check CHECK ((attempts <= 20)),
    CONSTRAINT agent_external_operations_check CHECK ((verification_millis = ((verification_requests)::bigint * 60000))),
    CONSTRAINT agent_external_operations_mode_check CHECK (((mode)::text = ANY (ARRAY[('write'::character varying)::text, ('lookup'::character varying)::text]))),
    CONSTRAINT agent_external_operations_status_check CHECK (((status)::text = ANY (ARRAY[('queued'::character varying)::text, ('dispatching'::character varying)::text, ('unknown'::character varying)::text, ('checking'::character varying)::text, ('applied'::character varying)::text, ('rejected'::character varying)::text]))),
    CONSTRAINT agent_external_operations_verification_requests_check CHECK (((verification_requests >= 0) AND (verification_requests <= 20))),
    CONSTRAINT agent_external_operations_write_reserved_millis_check CHECK ((write_reserved_millis >= 0))
);

-- Name: agent_fork_messages; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_fork_messages (
    conversation_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    ordinal bigint NOT NULL,
    id character varying(36) DEFAULT (gen_random_uuid())::text NOT NULL,
    role character varying(16) NOT NULL,
    content text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    message_kind character varying(24),
    CONSTRAINT agent_fork_messages_ordinal_check CHECK ((ordinal > 0)),
    CONSTRAINT agent_fork_messages_role_check CHECK (((role)::text = ANY ((ARRAY['user'::character varying, 'assistant'::character varying, 'system'::character varying])::text[])))
);

-- Name: agent_mcp_business_grants; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_mcp_business_grants (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    connection_id character varying(36) NOT NULL,
    resource character varying(150) NOT NULL,
    catalog_hash character varying(64) NOT NULL,
    tools jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT agent_mcp_business_grants_tools_check CHECK ((jsonb_typeof(tools) = 'array'::text))
);

-- Name: agent_mcp_calls; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_mcp_calls (
    id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    run_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    call_id character varying(200) NOT NULL,
    connection_id character varying(36) NOT NULL,
    tool_name character varying(200) NOT NULL,
    status character varying(24) NOT NULL,
    result_hash character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    input_hash character varying(64) DEFAULT repeat('0'::text, 64) NOT NULL,
    CONSTRAINT agent_mcp_calls_status_check CHECK (((status)::text = ANY (ARRAY[('started'::character varying)::text, ('succeeded'::character varying)::text, ('failed'::character varying)::text, ('unknown'::character varying)::text])))
);

-- Name: agent_mcp_connections; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_mcp_connections (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    name character varying(80) NOT NULL,
    profile character varying(80) NOT NULL,
    credential text,
    fingerprint character varying(64) NOT NULL,
    catalog jsonb DEFAULT '[]'::jsonb NOT NULL,
    revision bigint DEFAULT 1 NOT NULL,
    tested_at timestamp with time zone,
    error_code character varying(64),
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    endpoint character varying(2048),
    auth_mode character varying(12) DEFAULT 'none'::character varying NOT NULL,
    credential_expires_at timestamp with time zone,
    refresh_credential text,
    oauth_issuer character varying(2048),
    oauth_token_endpoint character varying(2048),
    oauth_refresh_nonce character varying(36),
    oauth_refresh_until timestamp with time zone,
    CONSTRAINT agent_mcp_auth_mode_check CHECK (((auth_mode)::text = ANY ((ARRAY['none'::character varying, 'bearer'::character varying, 'oauth'::character varying])::text[])))
);

-- Name: agent_mcp_oauth_states; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_mcp_oauth_states (
    state_hash character varying(64) NOT NULL,
    owner_id character varying(36) NOT NULL,
    connection_id character varying(36) NOT NULL,
    session_digest character varying(64) NOT NULL,
    revision bigint NOT NULL,
    issuer character varying(2048) NOT NULL,
    token_endpoint character varying(2048) NOT NULL,
    verifier_ciphertext text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone
);

-- Name: agent_memories; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_memories (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    content text NOT NULL,
    source_conversation_id character varying(36),
    revision bigint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    preference_key character varying(64) NOT NULL,
    preference_topic character varying(80),
    scope character varying(100),
    source_task_id character varying(36),
    evidence_at timestamp with time zone,
    CONSTRAINT agent_memories_active_topic_check CHECK (((revoked_at IS NOT NULL) OR ((preference_topic IS NOT NULL) AND (char_length((preference_topic)::text) > 0)))),
    CONSTRAINT agent_memories_content_check CHECK ((char_length(content) <= 1024)),
    CONSTRAINT agent_memories_preference_key_check CHECK (((preference_key)::text ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT agent_memories_revision_check CHECK ((revision > 0))
);

-- Name: agent_memory_operations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_memory_operations (
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    fingerprint character varying(64) NOT NULL,
    result jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: agent_memory_review_backfill; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_memory_review_backfill (
    singleton boolean DEFAULT true NOT NULL,
    cutoff timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    after_owner character varying(36) DEFAULT ''::character varying NOT NULL,
    completed boolean DEFAULT false NOT NULL,
    CONSTRAINT agent_memory_review_backfill_singleton_check CHECK (singleton)
);

-- Name: agent_memory_settings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_memory_settings (
    owner_id character varying(36) NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    revision bigint DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    evidence_after timestamp with time zone,
    evidence_message_id character varying(36)
);

-- Name: agent_schedule_occurrences; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_schedule_occurrences (
    task_id character varying(36) NOT NULL,
    schedule_id character varying(36) NOT NULL,
    scheduled_for timestamp with time zone NOT NULL
);

-- Name: agent_task_actions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_task_actions (
    task_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    kind character varying(16) NOT NULL,
    base_revision bigint NOT NULL,
    instruction text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    target_task_id character varying(36),
    target_goal_revision bigint,
    CONSTRAINT agent_task_actions_kind_check CHECK (((kind)::text = ANY ((ARRAY['steer'::character varying, 'resume'::character varying, 'edit'::character varying, 'queue_apply'::character varying, 'queue_withdraw'::character varying])::text[]))),
    CONSTRAINT agent_task_actions_queue_target_check CHECK (((((kind)::text = 'queue_apply'::text) AND (target_task_id IS NOT NULL) AND (target_goal_revision IS NOT NULL) AND (target_goal_revision > 0)) OR (((kind)::text <> 'queue_apply'::text) AND (target_task_id IS NULL) AND (target_goal_revision IS NULL))))
);

-- Name: agent_tasks; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_tasks (
    id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    session_digest character varying(64) NOT NULL,
    goal text NOT NULL,
    goal_revision bigint DEFAULT 1 NOT NULL,
    status character varying(24) NOT NULL,
    model_id character varying(64) NOT NULL,
    model_version character varying(64) NOT NULL,
    answer text,
    blocker character varying(64),
    fence bigint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    kind character varying(16) DEFAULT 'agent'::character varying NOT NULL,
    context_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    original_goal text NOT NULL,
    plan text DEFAULT ''::text NOT NULL,
    current_action character varying(64),
    budget_epoch integer DEFAULT 1 NOT NULL,
    thinking_bytes integer DEFAULT 0 NOT NULL,
    current_message_offset integer DEFAULT 0 NOT NULL,
    in_flight_model_request jsonb,
    expected_selection_revision bigint,
    workflow_input jsonb,
    workflow_checkpoint jsonb,
    trigger_message_id character varying(36),
    parent_task_id character varying(36),
    source_ref_json jsonb,
    rework_of_task_id character varying(36),
    queue_text_only boolean DEFAULT false NOT NULL,
    queue_disposition character varying(8),
    expected_approval_mode character varying(16),
    activated_skills jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT agent_tasks_budget_epoch_check CHECK ((budget_epoch > 0)),
    CONSTRAINT agent_tasks_current_message_offset_check CHECK ((current_message_offset >= 0)),
    CONSTRAINT agent_tasks_expected_approval_mode_check CHECK (((expected_approval_mode IS NULL) OR ((expected_approval_mode)::text = ANY (ARRAY[('default'::character varying)::text, ('bypass'::character varying)::text])))),
    CONSTRAINT agent_tasks_expected_selection_revision_check CHECK (((expected_selection_revision IS NULL) OR (expected_selection_revision >= 0))),
    CONSTRAINT agent_tasks_goal_check CHECK (((char_length(goal) >= 1) AND (char_length(goal) <= 18000))),
    CONSTRAINT agent_tasks_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_tasks_kind_check CHECK (((kind)::text = 'agent'::text)),
    CONSTRAINT agent_tasks_plan_check CHECK ((octet_length(plan) <= 32768)),
    CONSTRAINT agent_tasks_queue_disposition_check CHECK (((queue_disposition)::text = ANY ((ARRAY['removed'::character varying, 'applied'::character varying])::text[]))),
    CONSTRAINT agent_tasks_source_ref_json_check CHECK (((source_ref_json IS NULL) OR (jsonb_typeof(source_ref_json) = 'object'::text))),
    CONSTRAINT agent_tasks_status_check CHECK (((status)::text = ANY (ARRAY[('queued'::character varying)::text, ('running'::character varying)::text, ('stopping'::character varying)::text, ('waiting_confirmation'::character varying)::text, ('completed'::character varying)::text, ('blocked'::character varying)::text, ('cancelled'::character varying)::text]))),
    CONSTRAINT agent_tasks_thinking_bytes_check CHECK (((thinking_bytes >= 0) AND (thinking_bytes <= 65537)))
);

-- Name: agent_memory_review_sources; Type: VIEW; Schema: public; Owner: -

CREATE VIEW public.agent_memory_review_sources AS
 SELECT m.id AS message_id,
    m.owner_id,
    m.conversation_id,
    t.id AS task_id,
    m.created_at,
    m.content,
    t.status AS task_status
   FROM ((public.agent_conversation_messages m
     JOIN public.agent_tasks t ON ((((t.id)::text = (m.linked_task_id)::text) AND ((t.owner_id)::text = (m.owner_id)::text) AND ((t.conversation_id)::text = (m.conversation_id)::text))))
     LEFT JOIN public.agent_memory_settings s ON (((s.owner_id)::text = (m.owner_id)::text)))
  WHERE (((m.role)::text = 'user'::text) AND ((m.kind)::text = 'user_input'::text) AND (m.request_fingerprint IS NOT NULL) AND (m.operation_id IS NOT NULL) AND (t.parent_task_id IS NULL) AND (t.rework_of_task_id IS NULL) AND (t.source_ref_json IS NULL) AND (t.queue_disposition IS NULL) AND (NOT (EXISTS ( SELECT 1
           FROM public.agent_schedule_occurrences o
          WHERE ((o.task_id)::text = (t.id)::text)))) AND COALESCE(s.enabled, true) AND ((s.evidence_after IS NULL) OR (m.created_at > s.evidence_after) OR ((m.id)::text = (s.evidence_message_id)::text)) AND (m.created_at >= (statement_timestamp() - '90 days'::interval)) AND ((((m.action)::text = 'new_task'::text) AND ((m.id)::text = (t.trigger_message_id)::text) AND ((m.operation_id)::text = (t.operation_id)::text)) OR (((m.action)::text = 'steer'::text) AND ((m.target_task_id)::text = (t.id)::text) AND (EXISTS ( SELECT 1
           FROM public.agent_task_actions a
          WHERE (((a.task_id)::text = (t.id)::text) AND ((a.operation_id)::text = (m.operation_id)::text) AND ((a.kind)::text = 'steer'::text) AND (a.base_revision = m.target_goal_revision) AND (a.instruction = m.content)))))));

-- Name: agent_memory_reviews; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_memory_reviews (
    message_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    source_created_at timestamp with time zone NOT NULL,
    available_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    claim_token uuid,
    lease_until timestamp with time zone,
    attempts smallint DEFAULT 0 NOT NULL,
    finished_at timestamp with time zone,
    last_failure character varying(24),
    CONSTRAINT agent_memory_reviews_attempts_check CHECK (((attempts >= 0) AND (attempts <= 3))),
    CONSTRAINT agent_memory_reviews_check CHECK (((lease_until IS NULL) = (claim_token IS NULL))),
    CONSTRAINT agent_memory_reviews_check1 CHECK (((finished_at IS NULL) OR (claim_token IS NULL))),
    CONSTRAINT agent_memory_reviews_last_failure_check CHECK (((last_failure)::text = ANY ((ARRAY['model_unavailable'::character varying, 'model_failed'::character varying, 'timeout'::character varying, 'processing_failed'::character varying, 'lease_expired'::character varying])::text[])))
);

-- Name: agent_model_request_bindings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_request_bindings (
    request_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    run_id character varying(36) NOT NULL,
    selection_revision bigint NOT NULL,
    binding jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: agent_model_reservations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_reservations (
    operation_id character varying(36) NOT NULL,
    owner_id character varying(64) NOT NULL,
    task_id character varying(64) NOT NULL,
    run_id character varying(64) NOT NULL,
    budget_epoch integer NOT NULL,
    reserved_output integer NOT NULL,
    charged_output integer NOT NULL,
    input_tokens integer,
    cached_tokens integer,
    settled boolean DEFAULT false NOT NULL,
    CONSTRAINT agent_model_reservations_charged_output_check CHECK ((charged_output >= 0)),
    CONSTRAINT agent_model_reservations_reserved_output_check CHECK ((reserved_output > 0))
);

-- Name: agent_memory_reviews_waiting_for_model; Type: VIEW; Schema: public; Owner: -

CREATE VIEW public.agent_memory_reviews_waiting_for_model AS
 SELECT message_id
   FROM public.agent_memory_review_sources s
  WHERE (((task_status)::text = ANY ((ARRAY['queued'::character varying, 'running'::character varying])::text[])) AND (NOT (EXISTS ( SELECT 1
           FROM (public.agent_model_reservations r
             JOIN public.agent_model_request_bindings b ON ((((b.request_id)::text = (r.operation_id)::text) AND ((b.task_id)::text = (r.task_id)::text) AND ((b.owner_id)::text = (r.owner_id)::text) AND ((b.run_id)::text = (r.run_id)::text))))
          WHERE (((r.task_id)::text = (s.task_id)::text) AND ((r.owner_id)::text = (s.owner_id)::text) AND (b.created_at >= s.created_at))))));

-- Name: agent_model_catalog_cursors; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_catalog_cursors (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    revision bigint NOT NULL,
    after_profile_id character varying(36) NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '00:30:00'::interval) NOT NULL
);

-- Name: agent_model_catalogs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_catalogs (
    owner_id character varying(36) NOT NULL,
    revision bigint DEFAULT 0 NOT NULL,
    default_source character varying(16),
    default_profile_id character varying(36),
    CONSTRAINT agent_model_catalogs_personal_default_check CHECK ((((default_source IS NULL) AND (default_profile_id IS NULL)) OR ((default_source IS NOT NULL) AND ((default_source)::text = 'personal'::text) AND (default_profile_id IS NOT NULL)))),
    CONSTRAINT agent_model_catalogs_revision_check CHECK ((revision >= 0))
);

-- Name: agent_model_configuration_versions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_configuration_versions (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    revision bigint NOT NULL,
    model_name character varying(200) NOT NULL,
    enabled boolean NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    reasoning_summary boolean DEFAULT false NOT NULL,
    provider_version_id character varying(36) NOT NULL,
    CONSTRAINT agent_model_configuration_versions_revision_check CHECK ((revision > 0))
);

-- Name: agent_model_private_context; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_private_context (
    owner_id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    kind character varying(16) NOT NULL,
    content_hash character varying(64) NOT NULL,
    model_version character varying(128) NOT NULL,
    CONSTRAINT agent_model_private_context_kind_check CHECK (((kind)::text = ANY (ARRAY[('reasoning'::character varying)::text, ('response'::character varying)::text])))
);

-- Name: agent_model_profile_operations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_profile_operations (
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    receipt jsonb NOT NULL
);

-- Name: agent_model_profile_versions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_profile_versions (
    profile_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    version_id character varying(36) NOT NULL,
    profile_revision bigint NOT NULL,
    options jsonb NOT NULL,
    supported_efforts jsonb DEFAULT '[]'::jsonb NOT NULL,
    supports_vision boolean
);

-- Name: agent_model_profiles; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_profiles (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    revision bigint NOT NULL,
    name character varying(320) NOT NULL,
    current_version_id character varying(36) NOT NULL,
    archived boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    provider_id character varying(36) NOT NULL,
    CONSTRAINT agent_model_profiles_revision_check CHECK ((revision > 0))
);

-- Name: agent_model_provider_operations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_provider_operations (
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    request_hash text NOT NULL,
    receipt jsonb NOT NULL
);

-- Name: agent_model_provider_versions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_provider_versions (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    provider_id character varying(36) NOT NULL,
    api_style character varying(16) NOT NULL,
    base_url character varying(2048) NOT NULL,
    credential text NOT NULL,
    credential_binding character varying(36) NOT NULL,
    use_proxy boolean NOT NULL,
    CONSTRAINT agent_model_provider_versions_api_style_check CHECK (((api_style)::text = ANY ((ARRAY['responses'::character varying, 'gemini'::character varying])::text[])))
);

-- Name: agent_model_providers; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_providers (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    name character varying(80) NOT NULL,
    current_version_id character varying(36) NOT NULL,
    revision bigint NOT NULL,
    archived boolean DEFAULT false NOT NULL,
    CONSTRAINT agent_model_providers_revision_check CHECK ((revision > 0))
);

-- Name: agent_operations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_operations (
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    proposal_id character varying(36) NOT NULL,
    action character varying(16) NOT NULL,
    digest character varying(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_operations_action_check CHECK (((action)::text = ANY ((ARRAY['confirm'::character varying, 'reject'::character varying, 'reconcile'::character varying, 'respond'::character varying, 'authorize_mcp'::character varying])::text[])))
);

-- Name: agent_preference_observations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_preference_observations (
    owner_id character varying(36) NOT NULL,
    preference_key character varying(64) NOT NULL,
    assertion_hash character varying(64) NOT NULL,
    task_id character varying(36) NOT NULL,
    observed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    source_message_id character varying(36),
    preference_topic character varying(80),
    scope character varying(100),
    quote_start integer,
    quote_length integer,
    CONSTRAINT agent_preference_observations_quote_length_check CHECK ((quote_length > 0)),
    CONSTRAINT agent_preference_observations_quote_start_check CHECK ((quote_start > 0))
);

-- Name: agent_proposals; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_proposals (
    id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    run_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    call_id character varying(200) NOT NULL,
    kind character varying(32) NOT NULL,
    target_id character varying(36) NOT NULL,
    base_revision bigint NOT NULL,
    summary character varying(300) NOT NULL,
    digest character varying(64) NOT NULL,
    status character varying(24) NOT NULL,
    body text,
    asset_id character varying(36),
    receipt jsonb,
    expires_at timestamp with time zone DEFAULT (now() + '00:30:00'::interval) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    grant_id character varying(36),
    response jsonb,
    delivery_id character varying(36),
    auto_approved boolean DEFAULT false NOT NULL,
    CONSTRAINT agent_proposals_check CHECK (((body IS NULL) <> (asset_id IS NULL))),
    CONSTRAINT agent_proposals_check1 CHECK ((((status)::text = 'applied'::text) = (receipt IS NOT NULL))),
    CONSTRAINT agent_proposals_kind_check CHECK (((kind)::text = ANY ((ARRAY['document_edit'::character varying, 'document_create'::character varying, 'capture_note'::character varying, 'mcp_action'::character varying, 'user_input'::character varying, 'mcp_access'::character varying])::text[]))),
    CONSTRAINT agent_proposals_response_check CHECK (((((kind)::text <> 'user_input'::text) AND (response IS NULL)) OR (((kind)::text = 'user_input'::text) AND (((status)::text = 'applied'::text) = (response IS NOT NULL))))),
    CONSTRAINT agent_proposals_status_check CHECK (((status)::text = ANY (ARRAY[('pending'::character varying)::text, ('executing'::character varying)::text, ('unknown'::character varying)::text, ('applied'::character varying)::text, ('rejected'::character varying)::text, ('conflicted'::character varying)::text, ('expired'::character varying)::text, ('cancelled'::character varying)::text])))
);

-- Name: agent_runs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_runs (
    id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    fencing bigint NOT NULL,
    status character varying(24) NOT NULL,
    lease_until timestamp with time zone NOT NULL,
    context_json jsonb DEFAULT '[]'::jsonb NOT NULL,
    context_omitted integer DEFAULT 0 NOT NULL,
    model_requests integer DEFAULT 0 NOT NULL,
    active_millis bigint DEFAULT 0 NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    budget_epoch integer DEFAULT 1 NOT NULL,
    tool_calls integer DEFAULT 0 NOT NULL,
    goal_revision bigint DEFAULT 1 NOT NULL,
    previous_output text DEFAULT ''::text NOT NULL,
    CONSTRAINT agent_runs_active_millis_check CHECK ((active_millis >= 0)),
    CONSTRAINT agent_runs_context_omitted_check CHECK ((context_omitted >= 0)),
    CONSTRAINT agent_runs_model_requests_check CHECK ((model_requests >= 0)),
    CONSTRAINT agent_runs_status_check CHECK (((status)::text = ANY (ARRAY[('running'::character varying)::text, ('completed'::character varying)::text, ('blocked'::character varying)::text, ('cancelled'::character varying)::text]))),
    CONSTRAINT agent_runs_tool_calls_check CHECK ((tool_calls >= 0))
);

-- Name: agent_sandbox_commands; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_sandbox_commands (
    task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    call_id character varying(200) NOT NULL,
    sandbox_run_id character varying(36) NOT NULL,
    input_hash character varying(64) NOT NULL,
    state character varying(24) NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_sandbox_commands_state_check CHECK (((state)::text = ANY (ARRAY[('dispatched'::character varying)::text, ('succeeded'::character varying)::text, ('failed'::character varying)::text, ('unknown'::character varying)::text])))
);

-- Name: agent_sandbox_runs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_sandbox_runs (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    agent_run_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    status character varying(16) NOT NULL,
    deadline timestamp with time zone NOT NULL,
    revision bigint NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    cleanup_until timestamp with time zone DEFAULT now() NOT NULL,
    cleanup_token bigint DEFAULT 0 NOT NULL,
    conversation_id character varying(36),
    idle_until timestamp with time zone,
    allow_internet boolean DEFAULT false NOT NULL,
    CONSTRAINT agent_sandbox_runs_revision_check CHECK ((revision > 0)),
    CONSTRAINT agent_sandbox_runs_status_check CHECK (((status)::text = ANY (ARRAY[('creating'::character varying)::text, ('running'::character varying)::text, ('idle'::character varying)::text, ('closing'::character varying)::text, ('unknown'::character varying)::text, ('closed'::character varying)::text, ('failed'::character varying)::text])))
);

-- Name: agent_schedule_calls; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_schedule_calls (
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    call_id character varying(200) NOT NULL,
    fingerprint character varying(64) NOT NULL,
    result jsonb NOT NULL
);

-- Name: agent_schedules; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_schedules (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    created_by_task_id character varying(36) NOT NULL,
    session_digest character varying(64) NOT NULL,
    instruction text NOT NULL,
    type character varying(8) NOT NULL,
    run_at timestamp with time zone,
    cron character varying(256),
    time_zone character varying(128) NOT NULL,
    status character varying(16) NOT NULL,
    pause_reason character varying(32),
    next_run_at timestamp with time zone,
    retry_after timestamp with time zone,
    version bigint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_schedules_check CHECK (((((type)::text = 'once'::text) AND (run_at IS NOT NULL) AND (cron IS NULL)) OR (((type)::text = 'cron'::text) AND (cron IS NOT NULL) AND (run_at IS NULL)))),
    CONSTRAINT agent_schedules_check1 CHECK ((((status)::text = 'paused'::text) = (pause_reason IS NOT NULL))),
    CONSTRAINT agent_schedules_check2 CHECK ((((status)::text = 'active'::text) = (next_run_at IS NOT NULL))),
    CONSTRAINT agent_schedules_instruction_check CHECK (char_length(instruction) BETWEEN 1 AND 18000 AND octet_length(instruction) <= 65536),
    CONSTRAINT agent_schedules_pause_reason_check CHECK (((pause_reason)::text = ANY ((ARRAY['user'::character varying, 'session_expired'::character varying, 'conversation_full'::character varying])::text[]))),
    CONSTRAINT agent_schedules_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'paused'::character varying, 'completed'::character varying, 'cancelled'::character varying])::text[]))),
    CONSTRAINT agent_schedules_type_check CHECK (((type)::text = ANY ((ARRAY['once'::character varying, 'cron'::character varying])::text[]))),
    CONSTRAINT agent_schedules_version_check CHECK ((version > 0))
);

-- Name: agent_scope_session_state; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_scope_session_state (
    session_id character varying(255) NOT NULL,
    state_key character varying(255) NOT NULL,
    item_index integer DEFAULT 0 NOT NULL,
    state_data text NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);

-- Name: agent_skill_preferences; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_skill_preferences (
    owner_id character varying(36) NOT NULL,
    skill_id character varying(128) NOT NULL,
    enabled boolean NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: agent_skills; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_skills (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    name character varying(64) NOT NULL,
    description character varying(2048) NOT NULL,
    skill_md text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    source_kind character varying(24) NOT NULL,
    source_ref character varying(512),
    revision bigint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    file_manifest jsonb DEFAULT '[]'::jsonb NOT NULL,
    bundle_asset_id character varying(36) NOT NULL,
    bundle_sha256 character varying(64) NOT NULL,
    bundle_size integer NOT NULL,
    CONSTRAINT agent_skills_bundle_sha256_check CHECK (((bundle_sha256)::text ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT agent_skills_bundle_size_check CHECK (((bundle_size > 0) AND (bundle_size <= 6291456))),
    CONSTRAINT agent_skills_description_nonblank CHECK ((char_length(btrim((description)::text)) > 0)),
    CONSTRAINT agent_skills_file_manifest_array CHECK ((jsonb_typeof(file_manifest) = 'array'::text)),
    CONSTRAINT agent_skills_file_manifest_size CHECK ((octet_length((file_manifest)::text) <= 262144)),
    CONSTRAINT agent_skills_name_format CHECK (((name)::text ~ '^[a-z0-9][a-z0-9_-]{0,63}$'::text)),
    CONSTRAINT agent_skills_revision_positive CHECK ((revision > 0)),
    CONSTRAINT agent_skills_skill_md_size CHECK ((octet_length(skill_md) <= 524288)),
    CONSTRAINT agent_skills_source_kind_valid CHECK (((source_kind)::text = ANY (ARRAY[('manual'::character varying)::text, ('upload_md'::character varying)::text, ('upload_zip'::character varying)::text, ('url'::character varying)::text])))
);

-- Name: agent_stream_batches; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_stream_batches (
    id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    run_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    ordinal bigint NOT NULL,
    input_sha256 character varying(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_stream_batches_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_stream_batches_ordinal_check CHECK ((ordinal > 0))
);

-- Name: agent_stream_messages; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_stream_messages (
    id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    ordinal bigint NOT NULL,
    content text DEFAULT ''::text NOT NULL,
    closed_sequence bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_stream_messages_closed_sequence_check CHECK ((closed_sequence >= 0)),
    CONSTRAINT agent_stream_messages_content_check CHECK ((octet_length(content) <= 65536)),
    CONSTRAINT agent_stream_messages_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_stream_messages_ordinal_check CHECK ((ordinal > 0))
);

-- Name: agent_stream_segments; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_stream_segments (
    batch_id character varying(36) NOT NULL,
    part_ordinal integer NOT NULL,
    message_id character varying(36),
    kind character varying(16) NOT NULL,
    content text NOT NULL,
    CONSTRAINT agent_stream_segments_content_check CHECK ((octet_length(content) <= 4096)),
    CONSTRAINT agent_stream_segments_kind_check CHECK (((kind)::text = ANY (ARRAY[('text'::character varying)::text, ('thinking'::character varying)::text]))),
    CONSTRAINT agent_stream_segments_part_ordinal_check CHECK ((part_ordinal >= 0))
);

-- Name: agent_task_capabilities; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_task_capabilities (
    task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    snapshot jsonb NOT NULL
);

-- Name: agent_task_context_snapshots; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_task_context_snapshots (
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    snapshot jsonb NOT NULL,
    CONSTRAINT agent_task_context_snapshots_snapshot_check CHECK ((jsonb_typeof(snapshot) = 'object'::text))
);

-- Name: agent_task_deliveries; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_task_deliveries (
    id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    ordinal integer NOT NULL,
    kind character varying(24) NOT NULL,
    label character varying(200) NOT NULL,
    required boolean DEFAULT true NOT NULL,
    status character varying(24) NOT NULL,
    requirement_json jsonb NOT NULL,
    evidence_json jsonb,
    work_ref_json jsonb,
    reason character varying(128),
    next_action character varying(200),
    receipt_operation_id character varying(36),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_task_deliveries_evidence_check CHECK (((evidence_json IS NULL) OR (jsonb_typeof(evidence_json) = 'object'::text))),
    CONSTRAINT agent_task_deliveries_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_task_deliveries_kind_check CHECK (((kind)::text = ANY (ARRAY[('answer'::character varying)::text, ('output'::character varying)::text, ('document_edit'::character varying)::text, ('document_create'::character varying)::text, ('capture_note'::character varying)::text, ('mcp_action'::character varying)::text]))),
    CONSTRAINT agent_task_deliveries_ordinal_check CHECK ((ordinal >= 0)),
    CONSTRAINT agent_task_deliveries_requirement_check CHECK ((jsonb_typeof(requirement_json) = 'object'::text)),
    CONSTRAINT agent_task_deliveries_status_check CHECK (((status)::text = ANY (ARRAY[('pending'::character varying)::text, ('delivered'::character varying)::text, ('pending_approval'::character varying)::text, ('draft'::character varying)::text, ('incomplete'::character varying)::text, ('failed'::character varying)::text, ('unknown'::character varying)::text]))),
    CONSTRAINT agent_task_deliveries_work_ref_check CHECK (((work_ref_json IS NULL) OR (jsonb_typeof(work_ref_json) = 'object'::text)))
);

-- Name: agent_task_material_reads; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_task_material_reads (
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    source_task_id character varying(36) NOT NULL,
    material_id character varying(36) NOT NULL,
    max_read_offset integer DEFAULT 0 NOT NULL,
    touched_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT agent_task_material_reads_goal_rev_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_task_material_reads_offset_check CHECK ((max_read_offset >= 0))
);

-- Name: agent_task_mcp_business_access; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_task_mcp_business_access (
    task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    connection_id character varying(36) NOT NULL,
    grant_id character varying(36) NOT NULL,
    tool_name character varying(200) NOT NULL,
    catalog_hash character varying(64) NOT NULL,
    CONSTRAINT agent_task_mcp_business_access_goal_revision_check CHECK ((goal_revision > 0))
);

-- Name: agent_task_results; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_task_results (
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    kind character varying(24) NOT NULL,
    body text NOT NULL,
    completion_check jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_task_results_body_check CHECK (((octet_length(body) >= 1) AND (octet_length(body) <= 65536))),
    CONSTRAINT agent_task_results_kind_check CHECK (((kind)::text = 'answer'::text))
);

-- Name: agent_task_sandbox; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_task_sandbox (
    task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    options jsonb NOT NULL,
    template_id character varying(100),
    activated boolean DEFAULT false NOT NULL,
    CONSTRAINT agent_task_sandbox_options_check CHECK ((jsonb_typeof(options) = 'object'::text))
);

-- Name: agent_task_tool_services; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_task_tool_services (
    task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    provider character varying(16) NOT NULL,
    version_id character varying(36) NOT NULL
);

-- Name: agent_tool_attempts; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_tool_attempts (
    id character varying(36) NOT NULL,
    task_id character varying(64) NOT NULL,
    owner_id character varying(64) NOT NULL,
    run_id character varying(64) NOT NULL,
    goal_revision bigint NOT NULL,
    call_id character varying(200) NOT NULL,
    tool_name character varying(200) NOT NULL,
    input_hash character varying(64) NOT NULL,
    charged boolean NOT NULL
);

-- Name: agent_tool_service_operations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_tool_service_operations (
    owner_id character varying(36) NOT NULL,
    provider character varying(16) NOT NULL,
    operation_id character varying(36) NOT NULL,
    receipt jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

-- Name: agent_tool_service_settings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_tool_service_settings (
    owner_id character varying(36) NOT NULL,
    provider character varying(16) NOT NULL,
    revision bigint DEFAULT 0 NOT NULL,
    current_version_id character varying(36),
    CONSTRAINT agent_tool_service_settings_provider_check CHECK (((provider)::text = ANY (ARRAY[('tavily'::character varying)::text, ('e2b'::character varying)::text, ('outbound_proxy'::character varying)::text]))),
    CONSTRAINT agent_tool_service_settings_revision_check CHECK ((revision >= 0))
);

-- Name: agent_tool_service_versions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_tool_service_versions (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    provider character varying(16) NOT NULL,
    revision bigint NOT NULL,
    enabled boolean NOT NULL,
    credential text,
    template_id character varying(100),
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    allow_internet boolean DEFAULT false NOT NULL,
    endpoint_url text,
    CONSTRAINT agent_tool_service_versions_allow_internet_check CHECK ((((provider)::text <> 'tavily'::text) OR (NOT allow_internet))),
    CONSTRAINT agent_tool_service_versions_check CHECK (((NOT enabled) OR (credential IS NOT NULL))),
    CONSTRAINT agent_tool_service_versions_check1 CHECK ((((provider)::text <> 'tavily'::text) OR (template_id IS NULL))),
    CONSTRAINT agent_tool_service_versions_check2 CHECK ((((provider)::text <> 'e2b'::text) OR (NOT enabled) OR (template_id IS NOT NULL))),
    CONSTRAINT agent_tool_service_versions_endpoint_url_provider_check CHECK (((endpoint_url IS NULL) OR ((provider)::text = 'outbound_proxy'::text))),
    CONSTRAINT agent_tool_service_versions_outbound_proxy_endpoint_check CHECK ((((provider)::text <> 'outbound_proxy'::text) OR (NOT enabled) OR (endpoint_url IS NOT NULL))),
    CONSTRAINT agent_tool_service_versions_outbound_proxy_fields_check CHECK ((((provider)::text <> 'outbound_proxy'::text) OR ((template_id IS NULL) AND (NOT allow_internet)))),
    CONSTRAINT agent_tool_service_versions_provider_check CHECK (((provider)::text = ANY (ARRAY[('tavily'::character varying)::text, ('e2b'::character varying)::text, ('outbound_proxy'::character varying)::text]))),
    CONSTRAINT agent_tool_service_versions_revision_check CHECK ((revision > 0))
);

-- Name: agent_workspace_model_requests; Type: VIEW; Schema: public; Owner: -

CREATE VIEW public.agent_workspace_model_requests AS
 SELECT b.owner_id,
    t.conversation_id,
    b.created_at AS occurred_at,
    NULLIF((b.binding #>> '{model,name}'::text[]), ''::text) AS model_name,
        CASE
            WHEN r.settled THEN ((r.input_tokens)::bigint + r.charged_output)
            ELSE NULL::bigint
        END AS known_tokens
   FROM (((public.agent_model_request_bindings b
     JOIN public.agent_model_reservations r ON ((((r.operation_id)::text = (b.request_id)::text) AND ((r.owner_id)::text = (b.owner_id)::text) AND ((r.task_id)::text = (b.task_id)::text) AND ((r.run_id)::text = (b.run_id)::text))))
     JOIN public.agent_tasks t ON ((((t.id)::text = (b.task_id)::text) AND ((t.owner_id)::text = (b.owner_id)::text))))
     JOIN public.agent_conversations c ON ((((c.id)::text = (t.conversation_id)::text) AND ((c.owner_id)::text = (t.owner_id)::text))));

-- Name: agent_workspace_activity; Type: VIEW; Schema: public; Owner: -

CREATE VIEW public.agent_workspace_activity AS
 SELECT c.owner_id,
    c.id,
    c.title,
    a.occurred_at
   FROM (( SELECT agent_conversation_messages.owner_id,
            agent_conversation_messages.conversation_id,
            agent_conversation_messages.created_at AS occurred_at
           FROM public.agent_conversation_messages
        UNION ALL
         SELECT agent_tasks.owner_id,
            agent_tasks.conversation_id,
            agent_tasks.created_at
           FROM public.agent_tasks
        UNION ALL
         SELECT agent_workspace_model_requests.owner_id,
            agent_workspace_model_requests.conversation_id,
            agent_workspace_model_requests.occurred_at
           FROM public.agent_workspace_model_requests) a
     JOIN public.agent_conversations c ON ((((c.id)::text = (a.conversation_id)::text) AND ((c.owner_id)::text = (a.owner_id)::text))));

-- Name: agent_workspace_checkpoints; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_workspace_checkpoints (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    sandbox_run_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    operation_id character varying(240) NOT NULL,
    temporary_object_id character varying(36),
    state character varying(16) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    cleanup_after timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_workspace_checkpoints_check CHECK ((((state)::text <> 'saved'::text) OR (temporary_object_id IS NOT NULL))),
    CONSTRAINT agent_workspace_checkpoints_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_workspace_checkpoints_state_check CHECK (((state)::text = ANY (ARRAY[('preparing'::character varying)::text, ('saved'::character varying)::text, ('expiring'::character varying)::text, ('expired'::character varying)::text])))
);

-- Name: agent_workspace_output_versions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_workspace_output_versions (
    output_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    version integer NOT NULL,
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
    parent_output_id character varying(36),
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT agent_workspace_output_versions_role_check CHECK (((role)::text = ANY ((ARRAY['output'::character varying, 'source'::character varying])::text[]))),
    CONSTRAINT agent_workspace_output_versions_size_check CHECK (((size >= 0) AND (size <= 6291456))),
    CONSTRAINT agent_workspace_output_versions_source_kind_check CHECK (((source_kind)::text = ANY ((ARRAY['auto_scan'::character varying, 'explicit'::character varying])::text[]))),
    CONSTRAINT agent_workspace_output_versions_version_check CHECK ((version > 0))
);

-- Name: asset_direct_uploads; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.asset_direct_uploads (
    asset_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    prepared jsonb NOT NULL,
    status character varying(16) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    claimed_at timestamp with time zone,
    CONSTRAINT asset_direct_uploads_check CHECK ((((status)::text = 'deleting'::text) = (claimed_at IS NOT NULL))),
    CONSTRAINT asset_direct_uploads_status_check CHECK (((status)::text = ANY (ARRAY[('pending'::character varying)::text, ('completed'::character varying)::text, ('deleting'::character varying)::text])))
);

-- Name: asset_ephemeral_expirations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.asset_ephemeral_expirations (
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    temporary_id character varying(36) NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: asset_ephemeral_objects; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.asset_ephemeral_objects (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    object_key character varying(512) NOT NULL,
    file_name character varying(255) NOT NULL,
    content_type character varying(127) NOT NULL,
    state character varying(16) NOT NULL,
    size_bytes bigint NOT NULL,
    sha256 character varying(64) NOT NULL,
    created_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    expired_operation_id character varying(36),
    expired_at timestamp with time zone,
    cleanup_after timestamp with time zone,
    CONSTRAINT asset_ephemeral_objects_sha256_check CHECK (((sha256)::text ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT asset_ephemeral_objects_size_bytes_check CHECK (((size_bytes >= 0) AND (size_bytes <= 6291456))),
    CONSTRAINT asset_ephemeral_objects_state_check CHECK (((state)::text = ANY (ARRAY[('stored'::character varying)::text, ('expired'::character varying)::text])))
);

-- Name: asset_placements; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.asset_placements (
    asset_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    placement jsonb NOT NULL
);

-- Name: asset_upload_requests; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.asset_upload_requests (
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    asset_id character varying(36) NOT NULL,
    prepared jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    managed_key character varying(512),
    managed_state character varying(16),
    temporary_area character varying(16),
    temporary_deadline timestamp with time zone,
    temporary_after timestamp with time zone,
    CONSTRAINT asset_upload_requests_managed_state_check CHECK (((managed_state)::text = ANY (ARRAY[('pending'::character varying)::text, ('stored'::character varying)::text, ('expired'::character varying)::text, ('conflict'::character varying)::text]))),
    CONSTRAINT asset_upload_requests_temporary_area_check CHECK (((temporary_area)::text = ANY (ARRAY[('runs'::character varying)::text, ('snapshots'::character varying)::text])))
);

-- Name: assets; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.assets (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    object_key character varying(512) NOT NULL,
    file_name character varying(255) NOT NULL,
    content_type character varying(127) NOT NULL,
    size_bytes bigint NOT NULL,
    sha256 character varying(64) NOT NULL,
    state character varying(16) NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT assets_file_name_check CHECK (((char_length((file_name)::text) >= 1) AND (char_length((file_name)::text) <= 255))),
    CONSTRAINT assets_sha256_check CHECK (((sha256)::text ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT assets_size_bytes_check CHECK (((size_bytes >= 0) AND (size_bytes <= 20971520))),
    CONSTRAINT assets_state_check CHECK (((state)::text = 'stored'::text))
);

-- Name: capture_assets; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.capture_assets (
    owner_id character varying(36) NOT NULL,
    capture_id character varying(36) NOT NULL,
    asset_id character varying(36) NOT NULL,
    "position" smallint NOT NULL,
    width integer,
    height integer,
    CONSTRAINT capture_assets_dimensions_check CHECK (((width IS NULL) = (height IS NULL))),
    CONSTRAINT capture_assets_height_check CHECK (((height IS NULL) OR (height > 0))),
    CONSTRAINT capture_assets_position_check CHECK ((("position" >= 0) AND ("position" < 20))),
    CONSTRAINT capture_assets_width_check CHECK (((width IS NULL) OR (width > 0)))
);

-- Name: TABLE capture_assets; Type: COMMENT; Schema: public; Owner: -

COMMENT ON TABLE public.capture_assets IS '收集卡片附件引用及解码后的真实图片尺寸';

-- Name: capture_creation_receipts; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.capture_creation_receipts (
    owner_id character varying(36) NOT NULL,
    client_operation_id character varying(36) NOT NULL,
    request_hash character varying(64) NOT NULL,
    capture_id character varying(36) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capture_creation_receipts_request_hash_check CHECK (((request_hash)::text ~ '^[0-9a-f]{64}$'::text))
);

-- Name: TABLE capture_creation_receipts; Type: COMMENT; Schema: public; Owner: -

COMMENT ON TABLE public.capture_creation_receipts IS '收集卡片幂等创建回执';

-- Name: capture_enrichments; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.capture_enrichments (
    capture_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    status character varying(16) NOT NULL,
    summary text,
    image_caption text,
    model_name character varying(200),
    error_code character varying(64),
    attempts integer DEFAULT 0 NOT NULL,
    lease_owner character varying(64),
    lease_expires_at timestamp with time zone,
    next_attempt_at timestamp with time zone,
    enriched_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    basis character varying(24),
    CONSTRAINT capture_enrichments_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT capture_enrichments_basis_check CHECK (((basis)::text = ANY ((ARRAY['page_text'::character varying, 'page_description'::character varying, 'user_content'::character varying, 'image'::character varying, 'web_lookup'::character varying])::text[]))),
    CONSTRAINT capture_enrichments_image_caption_check CHECK (((image_caption IS NULL) OR (char_length(image_caption) <= 2000))),
    CONSTRAINT capture_enrichments_lease_check CHECK (((lease_owner IS NULL) = (lease_expires_at IS NULL))),
    CONSTRAINT capture_enrichments_status_check CHECK (((status)::text = ANY (ARRAY['pending'::text, 'ready'::text, 'skipped'::text, 'failed'::text]))),
    CONSTRAINT capture_enrichments_summary_check CHECK (((summary IS NULL) OR (char_length(summary) <= 2000)))
);

-- Name: TABLE capture_enrichments; Type: COMMENT; Schema: public; Owner: -

COMMENT ON TABLE public.capture_enrichments IS '收集卡片异步 AI 摘要与多模态图片理解结果';

-- Name: COLUMN capture_enrichments.basis; Type: COMMENT; Schema: public; Owner: -

COMMENT ON COLUMN public.capture_enrichments.basis IS '本次成功生成摘要所依据的材料，未知时为空';

-- Name: capture_entries; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.capture_entries (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    capture_id character varying(36) NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT capture_entries_body_check CHECK (((char_length(btrim(body)) >= 1) AND (char_length(body) <= 10000)))
);

-- Name: TABLE capture_entries; Type: COMMENT; Schema: public; Owner: -

COMMENT ON TABLE public.capture_entries IS '收集卡片的有序轻追记时间线';

-- Name: capture_snapshots; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.capture_snapshots (
    capture_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    status character varying(16) NOT NULL,
    origin character varying(16) NOT NULL,
    title text,
    description text,
    site_name text,
    author text,
    cover_asset_id character varying(36),
    cover_width integer,
    cover_height integer,
    cover_image_url text,
    readable_markdown text,
    error_code character varying(64),
    attempts integer DEFAULT 0 NOT NULL,
    lease_owner character varying(64),
    lease_expires_at timestamp with time zone,
    next_attempt_at timestamp with time zone,
    fetched_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capture_snapshots_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT capture_snapshots_author_check CHECK (((author IS NULL) OR (char_length(author) <= 200))),
    CONSTRAINT capture_snapshots_cover_dim_check CHECK ((((cover_width IS NULL) = (cover_height IS NULL)) AND ((cover_width IS NULL) OR ((cover_width > 0) AND (cover_height > 0))))),
    CONSTRAINT capture_snapshots_cover_url_check CHECK (((cover_image_url IS NULL) OR (char_length(cover_image_url) <= 4096))),
    CONSTRAINT capture_snapshots_description_check CHECK (((description IS NULL) OR (char_length(description) <= 2000))),
    CONSTRAINT capture_snapshots_lease_check CHECK (((lease_owner IS NULL) = (lease_expires_at IS NULL))),
    CONSTRAINT capture_snapshots_origin_check CHECK (((origin)::text = ANY (ARRAY['server'::text, 'extension'::text]))),
    CONSTRAINT capture_snapshots_readable_check CHECK (((readable_markdown IS NULL) OR (char_length(readable_markdown) <= 120000))),
    CONSTRAINT capture_snapshots_site_name_check CHECK (((site_name IS NULL) OR (char_length(site_name) <= 200))),
    CONSTRAINT capture_snapshots_status_check CHECK (((status)::text = ANY (ARRAY['pending'::text, 'ready'::text, 'failed'::text]))),
    CONSTRAINT capture_snapshots_title_check CHECK (((title IS NULL) OR (char_length(title) <= 300)))
);

-- Name: TABLE capture_snapshots; Type: COMMENT; Schema: public; Owner: -

COMMENT ON TABLE public.capture_snapshots IS '网页元信息、主文 Markdown 快照与封面图任务（支持服务端抓取与扩展直传）';

-- Name: capture_tag_links; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.capture_tag_links (
    owner_id character varying(36) NOT NULL,
    capture_id character varying(36) NOT NULL,
    tag_id character varying(36) NOT NULL,
    origin character varying(16) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capture_tag_links_origin_check CHECK (((origin)::text = ANY (ARRAY['user'::text, 'ai'::text])))
);

-- Name: TABLE capture_tag_links; Type: COMMENT; Schema: public; Owner: -

COMMENT ON TABLE public.capture_tag_links IS '收集卡片与标签关联，区分 user 手工标签与 ai 自动标签';

-- Name: capture_tags; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.capture_tags (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    name character varying(50) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capture_tags_name_check CHECK (((char_length(btrim((name)::text)) >= 1) AND (char_length((name)::text) <= 50) AND ((name)::text !~ '[[:cntrl:][:space:]]'::text)))
);

-- Name: TABLE capture_tags; Type: COMMENT; Schema: public; Owner: -

COMMENT ON TABLE public.capture_tags IS '账号级收集标签词表（大小写无关唯一）';

-- Name: captures; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.captures (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    kind character varying(16) NOT NULL,
    raw_text text NOT NULL,
    source_url text,
    source_hostname text,
    title text,
    pinned boolean DEFAULT false NOT NULL,
    archived boolean DEFAULT false NOT NULL,
    revision bigint DEFAULT 1 NOT NULL,
    trashed_at timestamp with time zone,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT captures_kind_check CHECK (((kind)::text = ANY (ARRAY['note'::text, 'link'::text, 'quote'::text, 'image'::text]))),
    CONSTRAINT captures_raw_text_check CHECK ((char_length(raw_text) <= 20000)),
    CONSTRAINT captures_revision_check CHECK ((revision >= 1)),
    CONSTRAINT captures_source_url_check CHECK (((source_url IS NULL) OR (char_length(source_url) <= 4096))),
    CONSTRAINT captures_title_check CHECK (((title IS NULL) OR (char_length(title) <= 300)))
);

-- Name: TABLE captures; Type: COMMENT; Schema: public; Owner: -

COMMENT ON TABLE public.captures IS '收集箱卡片核心表（Capture Engine v2）';

-- Name: capture_workspace_activity; Type: VIEW; Schema: public; Owner: -

CREATE VIEW public.capture_workspace_activity AS
 SELECT owner_id,
    id,
    title,
    created_at AS occurred_at
   FROM public.captures
  WHERE (trashed_at IS NULL);

-- Name: exchange_import_operations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.exchange_import_operations (
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    payload jsonb NOT NULL,
    CONSTRAINT exchange_operation_payload_object CHECK ((jsonb_typeof(payload) = 'object'::text)),
    CONSTRAINT exchange_operation_state CHECK (((payload ->> 'state'::text) = ANY (ARRAY['uploading'::text, 'failed'::text, 'completed'::text])))
);

-- Name: TABLE exchange_import_operations; Type: COMMENT; Schema: public; Owner: -

COMMENT ON TABLE public.exchange_import_operations IS '离线整批导入的操作状态与幂等收据；不保存文件原始字节或凭据';

-- Name: identity_accounts; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.identity_accounts (
    id character varying(36) NOT NULL,
    username character varying(64) NOT NULL,
    password_hash character varying(100) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT account_username_format CHECK (((username)::text ~ '^[a-z][a-z0-9_.@-]{2,63}$'::text))
);

-- Name: identity_device_authorizations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.identity_device_authorizations (
    id character varying(36) NOT NULL,
    device_hash character(64) NOT NULL,
    user_hash character(64) NOT NULL,
    display_name character varying(200) NOT NULL,
    state character varying(10) NOT NULL,
    owner_id character varying(36),
    created_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    last_polled_at timestamp with time zone,
    CONSTRAINT identity_device_authorizations_check CHECK ((expires_at > created_at)),
    CONSTRAINT identity_device_authorizations_check1 CHECK (((((state)::text = 'pending'::text) AND (owner_id IS NULL)) OR (((state)::text <> 'pending'::text) AND (owner_id IS NOT NULL)))),
    CONSTRAINT identity_device_authorizations_device_hash_check CHECK ((device_hash ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT identity_device_authorizations_state_check CHECK (((state)::text = ANY (ARRAY[('pending'::character varying)::text, ('approved'::character varying)::text, ('denied'::character varying)::text, ('consumed'::character varying)::text]))),
    CONSTRAINT identity_device_authorizations_user_hash_check CHECK ((user_hash ~ '^[a-f0-9]{64}$'::text))
);

-- Name: identity_device_sessions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.identity_device_sessions (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    client_name character varying(200) NOT NULL,
    created_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT identity_device_sessions_check CHECK ((expires_at > created_at))
);

-- Name: knowledge_content_edits; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_content_edits (
    owner_id character varying(36) NOT NULL,
    document_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    request_hash character(64) NOT NULL,
    digest character(64) NOT NULL,
    result_json jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT knowledge_content_edits_digest_check CHECK ((digest ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT knowledge_content_edits_request_hash_check CHECK ((request_hash ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT knowledge_content_edits_result_json_check CHECK (((jsonb_typeof(result_json) = 'object'::text) AND (octet_length((result_json)::text) <= 262144)))
);

-- Name: knowledge_document_attachments; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_document_attachments (
    owner_id character varying(36) NOT NULL,
    document_id character varying(36) NOT NULL,
    asset_id character varying(36) NOT NULL,
    created_at timestamp with time zone NOT NULL
);

-- Name: knowledge_document_blocks; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_document_blocks (
    owner_id character varying(36) NOT NULL,
    document_id character varying(36) NOT NULL,
    block_id character varying(64) NOT NULL,
    text text NOT NULL,
    "position" integer NOT NULL,
    CONSTRAINT knowledge_document_blocks_position_check CHECK (("position" >= 0))
);

-- Name: knowledge_document_checkpoints; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_document_checkpoints (
    owner_id character varying(36) NOT NULL,
    document_id character varying(36) NOT NULL,
    revision bigint NOT NULL,
    summary character varying(4000) NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT knowledge_document_checkpoints_revision_check CHECK ((revision >= 1))
);

-- Name: knowledge_document_content_assets; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_document_content_assets (
    owner_id character varying(36) NOT NULL,
    document_id character varying(36) NOT NULL,
    asset_id character varying(36) NOT NULL,
    "position" smallint NOT NULL,
    CONSTRAINT knowledge_document_content_assets_position_check CHECK ((("position" >= 0) AND ("position" <= 99)))
);

-- Name: knowledge_document_creations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_document_creations (
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    request_hash character(64) NOT NULL,
    document_id character varying(36) NOT NULL,
    receipt_json jsonb NOT NULL,
    CONSTRAINT knowledge_document_creations_receipt_json_check CHECK ((jsonb_typeof(receipt_json) = 'object'::text)),
    CONSTRAINT knowledge_document_creations_request_hash_check CHECK ((request_hash ~ '^[a-f0-9]{64}$'::text))
);

-- Name: knowledge_document_links; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_document_links (
    owner_id character varying(36) NOT NULL,
    source_document_id character varying(36) NOT NULL,
    source_block_id character varying(64) NOT NULL,
    target_document_id character varying(36) NOT NULL,
    target_block_id character varying(64),
    source_excerpt character varying(400) NOT NULL,
    "position" integer NOT NULL,
    CONSTRAINT knowledge_document_links_position_check CHECK (("position" >= 0))
);

-- Name: knowledge_document_navigation; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_document_navigation (
    document_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    parent_id character varying(36),
    "position" integer NOT NULL,
    CONSTRAINT knowledge_document_navigation_not_self CHECK (((parent_id IS NULL) OR ((parent_id)::text <> (document_id)::text))),
    CONSTRAINT knowledge_document_navigation_position_check CHECK (("position" >= 0))
);

-- Name: knowledge_document_navigation_state; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_document_navigation_state (
    owner_id character varying(36) NOT NULL,
    document_id character varying(36) NOT NULL,
    favorited_at timestamp with time zone,
    visited_at timestamp with time zone
);

-- Name: knowledge_document_tags; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_document_tags (
    document_id character varying(36) NOT NULL,
    tag_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL
);

-- Name: knowledge_document_version_assets; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_document_version_assets (
    owner_id character varying(36) NOT NULL,
    document_id character varying(36) NOT NULL,
    revision bigint NOT NULL,
    asset_id character varying(36) NOT NULL,
    CONSTRAINT knowledge_document_version_assets_revision_check CHECK ((revision >= 1))
);

-- Name: knowledge_document_versions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_document_versions (
    document_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    revision bigint NOT NULL,
    title text NOT NULL,
    content jsonb NOT NULL,
    saved_at timestamp with time zone NOT NULL,
    CONSTRAINT knowledge_document_versions_native_content_check CHECK (COALESCE(((jsonb_typeof(content) = 'object'::text) AND ((content -> 'schemaVersion'::text) = '4'::jsonb) AND (jsonb_typeof((content -> 'editor'::text)) = 'object'::text) AND (((content -> 'editor'::text) ->> 'type'::text) = 'doc'::text) AND (((content - 'schemaVersion'::text) - 'editor'::text) = '{}'::jsonb)), false)),
    CONSTRAINT knowledge_document_versions_revision_check CHECK ((revision >= 1))
);

-- Name: knowledge_documents; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_documents (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    title text NOT NULL,
    content jsonb NOT NULL,
    search_text text NOT NULL,
    revision bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    trashed_at timestamp with time zone,
    CONSTRAINT knowledge_documents_content_check CHECK (COALESCE(((jsonb_typeof(content) = 'object'::text) AND ((content -> 'schemaVersion'::text) = '4'::jsonb) AND (jsonb_typeof((content -> 'editor'::text)) = 'object'::text) AND (((content -> 'editor'::text) ->> 'type'::text) = 'doc'::text) AND (((content - 'schemaVersion'::text) - 'editor'::text) = '{}'::jsonb)), false)),
    CONSTRAINT knowledge_documents_revision_check CHECK ((revision >= 1)),
    CONSTRAINT knowledge_documents_title_check CHECK ((char_length(title) <= 200))
);

-- Name: knowledge_tags; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.knowledge_tags (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    name character varying(50) NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT knowledge_tags_name_check CHECK (((char_length((name)::text) >= 1) AND (char_length((name)::text) <= 50)))
);

-- Name: knowledge_workspace_activity; Type: VIEW; Schema: public; Owner: -

CREATE VIEW public.knowledge_workspace_activity AS
 SELECT d.owner_id,
    d.id,
    d.title,
    v.saved_at AS occurred_at
   FROM (public.knowledge_document_versions v
     JOIN public.knowledge_documents d ON ((((d.id)::text = (v.document_id)::text) AND ((d.owner_id)::text = (v.owner_id)::text))))
  WHERE (d.trashed_at IS NULL);

-- Name: knowledge_workspace_unnamed_titles; Type: VIEW; Schema: public; Owner: -

CREATE VIEW public.knowledge_workspace_unnamed_titles AS
 SELECT d.owner_id,
    d.id,
        CASE
            WHEN (length(s.sentence) > 40) THEN ("left"(s.sentence, 40) || '…'::text)
            ELSE COALESCE(NULLIF(s.sentence, ''::text), '未命名页面'::text)
        END AS title
   FROM ((public.knowledge_documents d
     CROSS JOIN LATERAL ( SELECT btrim(regexp_replace("substring"(d.search_text, '(?n)^[[:blank:]]*([^[:space:]].*)'::text), '[[:space:]]+'::text, ' '::text, 'g'::text)) AS first_line) l)
     CROSS JOIN LATERAL ( SELECT "substring"(l.first_line, '^.*?(?:[。！？]|[.!?](?= |$)|$)'::text) AS sentence) s)
  WHERE (d.trashed_at IS NULL);

-- Name: publishing_operations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.publishing_operations (
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    request_hash character varying(64) NOT NULL,
    receipt jsonb NOT NULL
);

-- Name: publishing_posts; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.publishing_posts (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    site_id character varying(36) NOT NULL,
    source_document_id character varying(36) NOT NULL,
    revision bigint NOT NULL,
    metadata jsonb NOT NULL,
    current_version_id character varying(36),
    fixed_slug character varying(100),
    published_at timestamp with time zone,
    CONSTRAINT publishing_posts_revision_check CHECK ((revision > 0))
);

-- Name: publishing_preview_assets; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.publishing_preview_assets (
    preview_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    asset_id character varying(36) NOT NULL
);

-- Name: publishing_previews; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.publishing_previews (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    site_id character varying(36) NOT NULL,
    post_id character varying(36),
    snapshot jsonb NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed boolean DEFAULT false NOT NULL
);

-- Name: publishing_sites; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.publishing_sites (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    site_key character varying(100) NOT NULL,
    revision bigint NOT NULL,
    draft jsonb NOT NULL,
    current_version_id character varying(36),
    CONSTRAINT publishing_sites_revision_check CHECK ((revision > 0)),
    CONSTRAINT publishing_sites_site_key_check CHECK (((site_key)::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text))
);

-- Name: publishing_version_assets; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.publishing_version_assets (
    version_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    asset_id character varying(36) NOT NULL,
    public_key character varying(36)
);

-- Name: publishing_versions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.publishing_versions (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    site_id character varying(36) NOT NULL,
    post_id character varying(36),
    version bigint NOT NULL,
    snapshot jsonb NOT NULL,
    search_text text NOT NULL,
    published_at timestamp with time zone NOT NULL,
    CONSTRAINT publishing_versions_version_check CHECK ((version > 0))
);

-- Name: settings_preferences; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.settings_preferences (
    owner_id character varying(36) NOT NULL,
    theme character varying(16) DEFAULT 'system'::character varying NOT NULL,
    document_font character varying(16) DEFAULT 'sans'::character varying NOT NULL,
    document_width character varying(16) DEFAULT 'standard'::character varying NOT NULL,
    CONSTRAINT settings_preferences_document_font_check CHECK (((document_font)::text = ANY (ARRAY[('sans'::character varying)::text, ('serif'::character varying)::text]))),
    CONSTRAINT settings_preferences_document_width_check CHECK (((document_width)::text = ANY (ARRAY[('standard'::character varying)::text, ('wide'::character varying)::text]))),
    CONSTRAINT settings_preferences_theme_check CHECK (((theme)::text = ANY (ARRAY[('system'::character varying)::text, ('light'::character varying)::text, ('dark'::character varying)::text])))
);

-- Name: workspace_object_activity; Type: VIEW; Schema: public; Owner: -

CREATE VIEW public.workspace_object_activity AS
 SELECT 'document'::text AS kind,
    knowledge_workspace_activity.owner_id,
    knowledge_workspace_activity.id,
    knowledge_workspace_activity.title,
    knowledge_workspace_activity.occurred_at
   FROM public.knowledge_workspace_activity
UNION ALL
 SELECT 'capture'::text AS kind,
    capture_workspace_activity.owner_id,
    capture_workspace_activity.id,
    capture_workspace_activity.title,
    capture_workspace_activity.occurred_at
   FROM public.capture_workspace_activity
UNION ALL
 SELECT 'conversation'::text AS kind,
    agent_workspace_activity.owner_id,
    agent_workspace_activity.id,
    agent_workspace_activity.title,
    agent_workspace_activity.occurred_at
   FROM public.agent_workspace_activity;

-- Name: agent_approval_settings_operations agent_approval_settings_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_approval_settings_operations
    ADD CONSTRAINT agent_approval_settings_operations_pkey PRIMARY KEY (owner_id, operation_id);

-- Name: agent_approval_settings agent_approval_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_approval_settings
    ADD CONSTRAINT agent_approval_settings_pkey PRIMARY KEY (owner_id);

-- Name: agent_capture_grants agent_capture_grants_owner_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_capture_grants
    ADD CONSTRAINT agent_capture_grants_owner_id_id_key UNIQUE (owner_id, id);

-- Name: agent_capture_grants agent_capture_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_capture_grants
    ADD CONSTRAINT agent_capture_grants_pkey PRIMARY KEY (id);

-- Name: agent_conversation_compactions agent_conversation_compaction_owner_id_conversation_id_oper_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_compactions
    ADD CONSTRAINT agent_conversation_compaction_owner_id_conversation_id_oper_key UNIQUE (owner_id, conversation_id, operation_id);

-- Name: agent_conversation_compactions agent_conversation_compactions_message_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_compactions
    ADD CONSTRAINT agent_conversation_compactions_message_id_key UNIQUE (message_id);

-- Name: agent_conversation_compactions agent_conversation_compactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_compactions
    ADD CONSTRAINT agent_conversation_compactions_pkey PRIMARY KEY (id);

-- Name: agent_conversation_document_reads agent_conversation_document_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_document_reads
    ADD CONSTRAINT agent_conversation_document_reads_pkey PRIMARY KEY (owner_id, task_id, goal_revision, document_id);

-- Name: agent_conversation_messages agent_conversation_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_messages
    ADD CONSTRAINT agent_conversation_messages_pkey PRIMARY KEY (id);

-- Name: agent_conversation_model_operations agent_conversation_model_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_model_operations
    ADD CONSTRAINT agent_conversation_model_operations_pkey PRIMARY KEY (conversation_id, operation_id);

-- Name: agent_conversation_model_selections agent_conversation_model_selections_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_model_selections
    ADD CONSTRAINT agent_conversation_model_selections_pkey PRIMARY KEY (conversation_id);

-- Name: agent_conversation_references agent_conversation_references_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_references
    ADD CONSTRAINT agent_conversation_references_pkey PRIMARY KEY (id);

-- Name: agent_conversation_references agent_conversation_references_scope_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_references
    ADD CONSTRAINT agent_conversation_references_scope_key UNIQUE (owner_id, conversation_id, ref_type, object_key);

-- Name: agent_conversations agent_conversations_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversations
    ADD CONSTRAINT agent_conversations_id_owner_id_key UNIQUE (id, owner_id);

-- Name: agent_conversations agent_conversations_owner_id_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversations
    ADD CONSTRAINT agent_conversations_owner_id_operation_id_key UNIQUE (owner_id, operation_id);

-- Name: agent_conversations agent_conversations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversations
    ADD CONSTRAINT agent_conversations_pkey PRIMARY KEY (id);

-- Name: agent_delegated_task_steps agent_delegated_task_steps_delegated_task_id_step_no_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_delegated_task_steps
    ADD CONSTRAINT agent_delegated_task_steps_delegated_task_id_step_no_key UNIQUE (delegated_task_id, step_no);

-- Name: agent_delegated_task_steps agent_delegated_task_steps_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_delegated_task_steps
    ADD CONSTRAINT agent_delegated_task_steps_pkey PRIMARY KEY (id);

-- Name: agent_delegated_tasks agent_delegated_tasks_parent_goal_ordinal_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_delegated_tasks
    ADD CONSTRAINT agent_delegated_tasks_parent_goal_ordinal_key UNIQUE (parent_task_id, goal_revision, ordinal);

-- Name: agent_delegated_tasks agent_delegated_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_delegated_tasks
    ADD CONSTRAINT agent_delegated_tasks_pkey PRIMARY KEY (id);

-- Name: agent_delegation_calls agent_delegation_calls_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_delegation_calls
    ADD CONSTRAINT agent_delegation_calls_pkey PRIMARY KEY (parent_task_id, goal_revision, call_id);

-- Name: agent_events agent_events_conversation_id_sequence_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_events
    ADD CONSTRAINT agent_events_conversation_id_sequence_key UNIQUE (conversation_id, sequence);

-- Name: agent_events agent_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_events
    ADD CONSTRAINT agent_events_pkey PRIMARY KEY (event_id);

-- Name: agent_execution_items agent_execution_items_ordinal_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_items
    ADD CONSTRAINT agent_execution_items_ordinal_key UNIQUE (ordinal);

-- Name: agent_execution_items agent_execution_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_items
    ADD CONSTRAINT agent_execution_items_pkey PRIMARY KEY (id);

-- Name: agent_execution_policies agent_execution_policies_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_policies
    ADD CONSTRAINT agent_execution_policies_pkey PRIMARY KEY (task_id, budget_epoch);

-- Name: agent_execution_results agent_execution_results_owner_id_task_id_goal_revision_call_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_results
    ADD CONSTRAINT agent_execution_results_owner_id_task_id_goal_revision_call_key UNIQUE (owner_id, task_id, goal_revision, call_id);

-- Name: agent_execution_results agent_execution_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_results
    ADD CONSTRAINT agent_execution_results_pkey PRIMARY KEY (ref);

-- Name: agent_execution_settings_operations agent_execution_settings_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_settings_operations
    ADD CONSTRAINT agent_execution_settings_operations_pkey PRIMARY KEY (owner_id, operation_id);

-- Name: agent_execution_settings agent_execution_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_settings
    ADD CONSTRAINT agent_execution_settings_pkey PRIMARY KEY (owner_id);

-- Name: agent_external_operations agent_external_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_external_operations
    ADD CONSTRAINT agent_external_operations_pkey PRIMARY KEY (proposal_id);

-- Name: agent_fork_messages agent_fork_messages_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_fork_messages
    ADD CONSTRAINT agent_fork_messages_id_key UNIQUE (id);

-- Name: agent_fork_messages agent_fork_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_fork_messages
    ADD CONSTRAINT agent_fork_messages_pkey PRIMARY KEY (conversation_id, ordinal);

-- Name: agent_mcp_business_grants agent_mcp_business_grants_id_owner_id_connection_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_business_grants
    ADD CONSTRAINT agent_mcp_business_grants_id_owner_id_connection_id_key UNIQUE (id, owner_id, connection_id);

-- Name: agent_mcp_business_grants agent_mcp_business_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_business_grants
    ADD CONSTRAINT agent_mcp_business_grants_pkey PRIMARY KEY (id);

-- Name: agent_mcp_calls agent_mcp_calls_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_calls
    ADD CONSTRAINT agent_mcp_calls_pkey PRIMARY KEY (id);

-- Name: agent_mcp_calls agent_mcp_calls_task_id_goal_revision_call_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_calls
    ADD CONSTRAINT agent_mcp_calls_task_id_goal_revision_call_id_key UNIQUE (task_id, goal_revision, call_id);

-- Name: agent_mcp_connections agent_mcp_connections_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_connections
    ADD CONSTRAINT agent_mcp_connections_id_owner_id_key UNIQUE (id, owner_id);

-- Name: agent_mcp_connections agent_mcp_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_connections
    ADD CONSTRAINT agent_mcp_connections_pkey PRIMARY KEY (id);

-- Name: agent_mcp_oauth_states agent_mcp_oauth_states_connection_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_oauth_states
    ADD CONSTRAINT agent_mcp_oauth_states_connection_id_key UNIQUE (connection_id);

-- Name: agent_mcp_oauth_states agent_mcp_oauth_states_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_oauth_states
    ADD CONSTRAINT agent_mcp_oauth_states_pkey PRIMARY KEY (state_hash);

-- Name: agent_memories agent_memories_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_id_owner_id_key UNIQUE (id, owner_id);

-- Name: agent_memories agent_memories_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_pkey PRIMARY KEY (id);

-- Name: agent_memory_operations agent_memory_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memory_operations
    ADD CONSTRAINT agent_memory_operations_pkey PRIMARY KEY (owner_id, operation_id);

-- Name: agent_memory_review_backfill agent_memory_review_backfill_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memory_review_backfill
    ADD CONSTRAINT agent_memory_review_backfill_pkey PRIMARY KEY (singleton);

-- Name: agent_memory_reviews agent_memory_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memory_reviews
    ADD CONSTRAINT agent_memory_reviews_pkey PRIMARY KEY (message_id);

-- Name: agent_memory_settings agent_memory_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memory_settings
    ADD CONSTRAINT agent_memory_settings_pkey PRIMARY KEY (owner_id);

-- Name: agent_model_catalog_cursors agent_model_catalog_cursors_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_catalog_cursors
    ADD CONSTRAINT agent_model_catalog_cursors_pkey PRIMARY KEY (id);

-- Name: agent_model_catalogs agent_model_catalogs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_catalogs
    ADD CONSTRAINT agent_model_catalogs_pkey PRIMARY KEY (owner_id);

-- Name: agent_model_configuration_versions agent_model_configuration_versions_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_configuration_versions
    ADD CONSTRAINT agent_model_configuration_versions_id_owner_id_key UNIQUE (id, owner_id);

-- Name: agent_model_configuration_versions agent_model_configuration_versions_owner_id_revision_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_configuration_versions
    ADD CONSTRAINT agent_model_configuration_versions_owner_id_revision_key UNIQUE (owner_id, revision);

-- Name: agent_model_configuration_versions agent_model_configuration_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_configuration_versions
    ADD CONSTRAINT agent_model_configuration_versions_pkey PRIMARY KEY (id);

-- Name: agent_model_private_context agent_model_private_context_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_private_context
    ADD CONSTRAINT agent_model_private_context_pkey PRIMARY KEY (owner_id, conversation_id, kind, content_hash, model_version);

-- Name: agent_model_profile_operations agent_model_profile_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_profile_operations
    ADD CONSTRAINT agent_model_profile_operations_pkey PRIMARY KEY (owner_id, operation_id);

-- Name: agent_model_profile_versions agent_model_profile_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_profile_versions
    ADD CONSTRAINT agent_model_profile_versions_pkey PRIMARY KEY (profile_id, profile_revision);

-- Name: agent_model_profile_versions agent_model_profile_versions_version_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_profile_versions
    ADD CONSTRAINT agent_model_profile_versions_version_id_key UNIQUE (version_id);

-- Name: agent_model_profiles agent_model_profiles_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_profiles
    ADD CONSTRAINT agent_model_profiles_id_owner_id_key UNIQUE (id, owner_id);

-- Name: agent_model_profiles agent_model_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_profiles
    ADD CONSTRAINT agent_model_profiles_pkey PRIMARY KEY (id);

-- Name: agent_model_provider_operations agent_model_provider_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_provider_operations
    ADD CONSTRAINT agent_model_provider_operations_pkey PRIMARY KEY (owner_id, operation_id);

-- Name: agent_model_provider_versions agent_model_provider_versions_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_provider_versions
    ADD CONSTRAINT agent_model_provider_versions_id_owner_id_key UNIQUE (id, owner_id);

-- Name: agent_model_provider_versions agent_model_provider_versions_id_owner_id_provider_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_provider_versions
    ADD CONSTRAINT agent_model_provider_versions_id_owner_id_provider_id_key UNIQUE (id, owner_id, provider_id);

-- Name: agent_model_provider_versions agent_model_provider_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_provider_versions
    ADD CONSTRAINT agent_model_provider_versions_pkey PRIMARY KEY (id);

-- Name: agent_model_providers agent_model_providers_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_providers
    ADD CONSTRAINT agent_model_providers_id_owner_id_key UNIQUE (id, owner_id);

-- Name: agent_model_providers agent_model_providers_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_providers
    ADD CONSTRAINT agent_model_providers_pkey PRIMARY KEY (id);

-- Name: agent_model_request_bindings agent_model_request_bindings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_request_bindings
    ADD CONSTRAINT agent_model_request_bindings_pkey PRIMARY KEY (request_id);

-- Name: agent_model_reservations agent_model_reservations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_reservations
    ADD CONSTRAINT agent_model_reservations_pkey PRIMARY KEY (operation_id);

-- Name: agent_operations agent_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_operations
    ADD CONSTRAINT agent_operations_pkey PRIMARY KEY (owner_id, operation_id);

-- Name: agent_preference_observations agent_preference_observations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_preference_observations
    ADD CONSTRAINT agent_preference_observations_pkey PRIMARY KEY (owner_id, preference_key);

-- Name: agent_proposals agent_proposals_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_proposals
    ADD CONSTRAINT agent_proposals_id_owner_id_key UNIQUE (id, owner_id);

-- Name: agent_proposals agent_proposals_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_proposals
    ADD CONSTRAINT agent_proposals_pkey PRIMARY KEY (id);

-- Name: agent_proposals agent_proposals_task_id_goal_revision_call_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_proposals
    ADD CONSTRAINT agent_proposals_task_id_goal_revision_call_id_key UNIQUE (task_id, goal_revision, call_id);

-- Name: agent_runs agent_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_runs
    ADD CONSTRAINT agent_runs_pkey PRIMARY KEY (id);

-- Name: agent_runs agent_runs_task_id_fencing_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_runs
    ADD CONSTRAINT agent_runs_task_id_fencing_key UNIQUE (task_id, fencing);

-- Name: agent_sandbox_commands agent_sandbox_commands_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_sandbox_commands
    ADD CONSTRAINT agent_sandbox_commands_pkey PRIMARY KEY (task_id, goal_revision, call_id);

-- Name: agent_sandbox_runs agent_sandbox_runs_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_sandbox_runs
    ADD CONSTRAINT agent_sandbox_runs_id_owner_id_key UNIQUE (id, owner_id);

-- Name: agent_sandbox_runs agent_sandbox_runs_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_sandbox_runs
    ADD CONSTRAINT agent_sandbox_runs_operation_id_key UNIQUE (operation_id);

-- Name: agent_sandbox_runs agent_sandbox_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_sandbox_runs
    ADD CONSTRAINT agent_sandbox_runs_pkey PRIMARY KEY (id);

-- Name: agent_schedule_calls agent_schedule_calls_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_schedule_calls
    ADD CONSTRAINT agent_schedule_calls_pkey PRIMARY KEY (task_id, goal_revision, call_id);

-- Name: agent_schedule_occurrences agent_schedule_occurrences_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_schedule_occurrences
    ADD CONSTRAINT agent_schedule_occurrences_pkey PRIMARY KEY (task_id);

-- Name: agent_schedule_occurrences agent_schedule_occurrences_schedule_id_scheduled_for_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_schedule_occurrences
    ADD CONSTRAINT agent_schedule_occurrences_schedule_id_scheduled_for_key UNIQUE (schedule_id, scheduled_for);

-- Name: agent_schedules agent_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_schedules
    ADD CONSTRAINT agent_schedules_pkey PRIMARY KEY (id);

-- Name: agent_scope_session_state agent_scope_session_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_scope_session_state
    ADD CONSTRAINT agent_scope_session_state_pkey PRIMARY KEY (session_id, state_key, item_index);

-- Name: agent_skill_preferences agent_skill_preferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_skill_preferences
    ADD CONSTRAINT agent_skill_preferences_pkey PRIMARY KEY (owner_id, skill_id);

-- Name: agent_skills agent_skills_owner_name_unique; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_skills
    ADD CONSTRAINT agent_skills_owner_name_unique UNIQUE (owner_id, name);

-- Name: agent_skills agent_skills_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_skills
    ADD CONSTRAINT agent_skills_pkey PRIMARY KEY (id);

-- Name: agent_stream_batches agent_stream_batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_stream_batches
    ADD CONSTRAINT agent_stream_batches_pkey PRIMARY KEY (id);

-- Name: agent_stream_batches agent_stream_batches_run_id_ordinal_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_stream_batches
    ADD CONSTRAINT agent_stream_batches_run_id_ordinal_key UNIQUE (run_id, ordinal);

-- Name: agent_stream_messages agent_stream_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_stream_messages
    ADD CONSTRAINT agent_stream_messages_pkey PRIMARY KEY (id);

-- Name: agent_stream_messages agent_stream_messages_task_id_ordinal_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_stream_messages
    ADD CONSTRAINT agent_stream_messages_task_id_ordinal_key UNIQUE (task_id, ordinal);

-- Name: agent_stream_segments agent_stream_segments_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_stream_segments
    ADD CONSTRAINT agent_stream_segments_pkey PRIMARY KEY (batch_id, part_ordinal);

-- Name: agent_task_actions agent_task_actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_actions
    ADD CONSTRAINT agent_task_actions_pkey PRIMARY KEY (task_id, operation_id);

-- Name: agent_task_capabilities agent_task_capabilities_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_capabilities
    ADD CONSTRAINT agent_task_capabilities_pkey PRIMARY KEY (task_id);

-- Name: agent_task_context_snapshots agent_task_context_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_context_snapshots
    ADD CONSTRAINT agent_task_context_snapshots_pkey PRIMARY KEY (owner_id, task_id, goal_revision);

-- Name: agent_task_deliveries agent_task_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_deliveries
    ADD CONSTRAINT agent_task_deliveries_pkey PRIMARY KEY (id);

-- Name: agent_task_deliveries agent_task_deliveries_task_rev_ord_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_deliveries
    ADD CONSTRAINT agent_task_deliveries_task_rev_ord_key UNIQUE (task_id, goal_revision, ordinal);

-- Name: agent_task_material_reads agent_task_material_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_material_reads
    ADD CONSTRAINT agent_task_material_reads_pkey PRIMARY KEY (task_id, goal_revision, source_task_id, material_id);

-- Name: agent_task_materials agent_task_materials_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_materials
    ADD CONSTRAINT agent_task_materials_pkey PRIMARY KEY (id);

-- Name: agent_task_materials agent_task_materials_task_id_document_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_materials
    ADD CONSTRAINT agent_task_materials_task_id_document_id_key UNIQUE (task_id, document_id);

-- Name: agent_task_mcp_business_access agent_task_mcp_business_access_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_mcp_business_access
    ADD CONSTRAINT agent_task_mcp_business_access_pkey PRIMARY KEY (task_id, goal_revision, grant_id, tool_name);

-- Name: agent_task_results agent_task_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_results
    ADD CONSTRAINT agent_task_results_pkey PRIMARY KEY (task_id);

-- Name: agent_task_sandbox agent_task_sandbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_sandbox
    ADD CONSTRAINT agent_task_sandbox_pkey PRIMARY KEY (task_id);

-- Name: agent_task_tool_services agent_task_tool_services_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_tool_services
    ADD CONSTRAINT agent_task_tool_services_pkey PRIMARY KEY (task_id, provider);

-- Name: agent_tasks agent_tasks_conversation_id_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tasks
    ADD CONSTRAINT agent_tasks_conversation_id_operation_id_key UNIQUE (conversation_id, operation_id);

-- Name: agent_tasks agent_tasks_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tasks
    ADD CONSTRAINT agent_tasks_id_owner_id_key UNIQUE (id, owner_id);

-- Name: agent_tasks agent_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tasks
    ADD CONSTRAINT agent_tasks_pkey PRIMARY KEY (id);

-- Name: agent_tool_attempts agent_tool_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_attempts
    ADD CONSTRAINT agent_tool_attempts_pkey PRIMARY KEY (id);

-- Name: agent_tool_service_operations agent_tool_service_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_service_operations
    ADD CONSTRAINT agent_tool_service_operations_pkey PRIMARY KEY (owner_id, provider, operation_id);

-- Name: agent_tool_service_settings agent_tool_service_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_service_settings
    ADD CONSTRAINT agent_tool_service_settings_pkey PRIMARY KEY (owner_id, provider);

-- Name: agent_tool_service_versions agent_tool_service_versions_owner_id_provider_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_service_versions
    ADD CONSTRAINT agent_tool_service_versions_owner_id_provider_id_key UNIQUE (owner_id, provider, id);

-- Name: agent_tool_service_versions agent_tool_service_versions_owner_id_provider_revision_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_service_versions
    ADD CONSTRAINT agent_tool_service_versions_owner_id_provider_revision_key UNIQUE (owner_id, provider, revision);

-- Name: agent_tool_service_versions agent_tool_service_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_service_versions
    ADD CONSTRAINT agent_tool_service_versions_pkey PRIMARY KEY (id);

-- Name: agent_workspace_checkpoints agent_workspace_checkpoints_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_checkpoints
    ADD CONSTRAINT agent_workspace_checkpoints_id_owner_id_key UNIQUE (id, owner_id);

-- Name: agent_workspace_checkpoints agent_workspace_checkpoints_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_checkpoints
    ADD CONSTRAINT agent_workspace_checkpoints_pkey PRIMARY KEY (id);

-- Name: agent_workspace_checkpoints agent_workspace_checkpoints_task_id_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_checkpoints
    ADD CONSTRAINT agent_workspace_checkpoints_task_id_operation_id_key UNIQUE (task_id, operation_id);

-- Name: agent_workspace_output_versions agent_workspace_output_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_output_versions
    ADD CONSTRAINT agent_workspace_output_versions_pkey PRIMARY KEY (output_id, version);

-- Name: agent_workspace_outputs agent_workspace_outputs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_outputs
    ADD CONSTRAINT agent_workspace_outputs_pkey PRIMARY KEY (id);

-- Name: agent_workspace_outputs agent_workspace_outputs_task_path_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_outputs
    ADD CONSTRAINT agent_workspace_outputs_task_path_key UNIQUE (task_id, goal_revision, relative_path);

-- Name: asset_direct_uploads asset_direct_uploads_owner_id_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_direct_uploads
    ADD CONSTRAINT asset_direct_uploads_owner_id_operation_id_key UNIQUE (owner_id, operation_id);

-- Name: asset_direct_uploads asset_direct_uploads_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_direct_uploads
    ADD CONSTRAINT asset_direct_uploads_pkey PRIMARY KEY (asset_id);

-- Name: asset_ephemeral_expirations asset_ephemeral_expirations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_ephemeral_expirations
    ADD CONSTRAINT asset_ephemeral_expirations_pkey PRIMARY KEY (owner_id, operation_id);

-- Name: asset_ephemeral_objects asset_ephemeral_objects_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_ephemeral_objects
    ADD CONSTRAINT asset_ephemeral_objects_id_owner_id_key UNIQUE (id, owner_id);

-- Name: asset_ephemeral_objects asset_ephemeral_objects_object_key_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_ephemeral_objects
    ADD CONSTRAINT asset_ephemeral_objects_object_key_key UNIQUE (object_key);

-- Name: asset_ephemeral_objects asset_ephemeral_objects_owner_id_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_ephemeral_objects
    ADD CONSTRAINT asset_ephemeral_objects_owner_id_operation_id_key UNIQUE (owner_id, operation_id);

-- Name: asset_ephemeral_objects asset_ephemeral_objects_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_ephemeral_objects
    ADD CONSTRAINT asset_ephemeral_objects_pkey PRIMARY KEY (id);

-- Name: asset_placements asset_placements_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_placements
    ADD CONSTRAINT asset_placements_pkey PRIMARY KEY (asset_id);

-- Name: asset_upload_requests asset_upload_requests_asset_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_upload_requests
    ADD CONSTRAINT asset_upload_requests_asset_id_key UNIQUE (asset_id);

-- Name: asset_upload_requests asset_upload_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_upload_requests
    ADD CONSTRAINT asset_upload_requests_pkey PRIMARY KEY (owner_id, operation_id);

-- Name: assets assets_id_owner_unique; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_id_owner_unique UNIQUE (id, owner_id);

-- Name: assets assets_object_key_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_object_key_key UNIQUE (object_key);

-- Name: assets assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_pkey PRIMARY KEY (id);

-- Name: capture_assets capture_assets_capture_id_position_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_assets
    ADD CONSTRAINT capture_assets_capture_id_position_key UNIQUE (capture_id, "position");

-- Name: capture_assets capture_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_assets
    ADD CONSTRAINT capture_assets_pkey PRIMARY KEY (capture_id, asset_id);

-- Name: capture_creation_receipts capture_creation_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_creation_receipts
    ADD CONSTRAINT capture_creation_receipts_pkey PRIMARY KEY (owner_id, client_operation_id);

-- Name: capture_enrichments capture_enrichments_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_enrichments
    ADD CONSTRAINT capture_enrichments_pkey PRIMARY KEY (capture_id);

-- Name: capture_entries capture_entries_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_entries
    ADD CONSTRAINT capture_entries_id_owner_id_key UNIQUE (id, owner_id);

-- Name: capture_entries capture_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_entries
    ADD CONSTRAINT capture_entries_pkey PRIMARY KEY (id);

-- Name: capture_snapshots capture_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_snapshots
    ADD CONSTRAINT capture_snapshots_pkey PRIMARY KEY (capture_id);

-- Name: capture_tag_links capture_tag_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_tag_links
    ADD CONSTRAINT capture_tag_links_pkey PRIMARY KEY (owner_id, capture_id, tag_id);

-- Name: capture_tags capture_tags_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_tags
    ADD CONSTRAINT capture_tags_id_owner_id_key UNIQUE (id, owner_id);

-- Name: capture_tags capture_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_tags
    ADD CONSTRAINT capture_tags_pkey PRIMARY KEY (id);

-- Name: captures captures_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.captures
    ADD CONSTRAINT captures_id_owner_id_key UNIQUE (id, owner_id);

-- Name: captures captures_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.captures
    ADD CONSTRAINT captures_pkey PRIMARY KEY (id);

-- Name: exchange_import_operations exchange_import_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.exchange_import_operations
    ADD CONSTRAINT exchange_import_operations_pkey PRIMARY KEY (owner_id, operation_id);

-- Name: identity_accounts identity_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.identity_accounts
    ADD CONSTRAINT identity_accounts_pkey PRIMARY KEY (id);

-- Name: identity_accounts identity_accounts_username_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.identity_accounts
    ADD CONSTRAINT identity_accounts_username_key UNIQUE (username);

-- Name: identity_device_authorizations identity_device_authorizations_device_hash_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.identity_device_authorizations
    ADD CONSTRAINT identity_device_authorizations_device_hash_key UNIQUE (device_hash);

-- Name: identity_device_authorizations identity_device_authorizations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.identity_device_authorizations
    ADD CONSTRAINT identity_device_authorizations_pkey PRIMARY KEY (id);

-- Name: identity_device_authorizations identity_device_authorizations_user_hash_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.identity_device_authorizations
    ADD CONSTRAINT identity_device_authorizations_user_hash_key UNIQUE (user_hash);

-- Name: identity_device_sessions identity_device_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.identity_device_sessions
    ADD CONSTRAINT identity_device_sessions_pkey PRIMARY KEY (id);

-- Name: knowledge_content_edits knowledge_content_edits_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_content_edits
    ADD CONSTRAINT knowledge_content_edits_pkey PRIMARY KEY (owner_id, document_id, operation_id);

-- Name: knowledge_document_attachments knowledge_document_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_attachments
    ADD CONSTRAINT knowledge_document_attachments_pkey PRIMARY KEY (document_id, asset_id);

-- Name: knowledge_document_blocks knowledge_document_blocks_document_id_position_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_blocks
    ADD CONSTRAINT knowledge_document_blocks_document_id_position_key UNIQUE (document_id, "position");

-- Name: knowledge_document_blocks knowledge_document_blocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_blocks
    ADD CONSTRAINT knowledge_document_blocks_pkey PRIMARY KEY (document_id, block_id);

-- Name: knowledge_document_checkpoints knowledge_document_checkpoints_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_checkpoints
    ADD CONSTRAINT knowledge_document_checkpoints_pkey PRIMARY KEY (document_id, revision);

-- Name: knowledge_document_content_assets knowledge_document_content_assets_document_id_position_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_content_assets
    ADD CONSTRAINT knowledge_document_content_assets_document_id_position_key UNIQUE (document_id, "position");

-- Name: knowledge_document_content_assets knowledge_document_content_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_content_assets
    ADD CONSTRAINT knowledge_document_content_assets_pkey PRIMARY KEY (document_id, asset_id);

-- Name: knowledge_document_creations knowledge_document_creations_document_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_creations
    ADD CONSTRAINT knowledge_document_creations_document_id_key UNIQUE (document_id);

-- Name: knowledge_document_creations knowledge_document_creations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_creations
    ADD CONSTRAINT knowledge_document_creations_pkey PRIMARY KEY (owner_id, operation_id);

-- Name: knowledge_document_links knowledge_document_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_links
    ADD CONSTRAINT knowledge_document_links_pkey PRIMARY KEY (source_document_id, "position");

-- Name: knowledge_document_navigation knowledge_document_navigation_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_navigation
    ADD CONSTRAINT knowledge_document_navigation_pkey PRIMARY KEY (document_id, owner_id);

-- Name: knowledge_document_navigation knowledge_document_navigation_sibling_position; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_navigation
    ADD CONSTRAINT knowledge_document_navigation_sibling_position UNIQUE NULLS NOT DISTINCT (owner_id, parent_id, "position") DEFERRABLE INITIALLY DEFERRED;

-- Name: knowledge_document_navigation_state knowledge_document_navigation_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_navigation_state
    ADD CONSTRAINT knowledge_document_navigation_state_pkey PRIMARY KEY (owner_id, document_id);

-- Name: knowledge_document_tags knowledge_document_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_tags
    ADD CONSTRAINT knowledge_document_tags_pkey PRIMARY KEY (document_id, tag_id);

-- Name: knowledge_document_version_assets knowledge_document_version_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_version_assets
    ADD CONSTRAINT knowledge_document_version_assets_pkey PRIMARY KEY (document_id, revision, asset_id);

-- Name: knowledge_document_versions knowledge_document_versions_owner_revision_unique; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_versions
    ADD CONSTRAINT knowledge_document_versions_owner_revision_unique UNIQUE (document_id, revision, owner_id);

-- Name: knowledge_document_versions knowledge_document_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_versions
    ADD CONSTRAINT knowledge_document_versions_pkey PRIMARY KEY (document_id, revision);

-- Name: knowledge_documents knowledge_documents_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_documents
    ADD CONSTRAINT knowledge_documents_id_owner_id_key UNIQUE (id, owner_id);

-- Name: knowledge_documents knowledge_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_documents
    ADD CONSTRAINT knowledge_documents_pkey PRIMARY KEY (id);

-- Name: knowledge_tags knowledge_tags_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_tags
    ADD CONSTRAINT knowledge_tags_id_owner_id_key UNIQUE (id, owner_id);

-- Name: knowledge_tags knowledge_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_tags
    ADD CONSTRAINT knowledge_tags_pkey PRIMARY KEY (id);

-- Name: publishing_operations publishing_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_operations
    ADD CONSTRAINT publishing_operations_pkey PRIMARY KEY (owner_id, operation_id);

-- Name: publishing_posts publishing_posts_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_posts
    ADD CONSTRAINT publishing_posts_id_owner_id_key UNIQUE (id, owner_id);

-- Name: publishing_posts publishing_posts_owner_id_source_document_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_posts
    ADD CONSTRAINT publishing_posts_owner_id_source_document_id_key UNIQUE (owner_id, source_document_id);

-- Name: publishing_posts publishing_posts_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_posts
    ADD CONSTRAINT publishing_posts_pkey PRIMARY KEY (id);

-- Name: publishing_posts publishing_posts_site_id_fixed_slug_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_posts
    ADD CONSTRAINT publishing_posts_site_id_fixed_slug_key UNIQUE (site_id, fixed_slug);

-- Name: publishing_preview_assets publishing_preview_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_preview_assets
    ADD CONSTRAINT publishing_preview_assets_pkey PRIMARY KEY (preview_id, asset_id);

-- Name: publishing_previews publishing_previews_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_previews
    ADD CONSTRAINT publishing_previews_id_owner_id_key UNIQUE (id, owner_id);

-- Name: publishing_previews publishing_previews_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_previews
    ADD CONSTRAINT publishing_previews_pkey PRIMARY KEY (id);

-- Name: publishing_sites publishing_sites_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_sites
    ADD CONSTRAINT publishing_sites_id_owner_id_key UNIQUE (id, owner_id);

-- Name: publishing_sites publishing_sites_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_sites
    ADD CONSTRAINT publishing_sites_owner_id_key UNIQUE (owner_id);

-- Name: publishing_sites publishing_sites_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_sites
    ADD CONSTRAINT publishing_sites_pkey PRIMARY KEY (id);

-- Name: publishing_sites publishing_sites_site_key_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_sites
    ADD CONSTRAINT publishing_sites_site_key_key UNIQUE (site_key);

-- Name: publishing_version_assets publishing_version_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_version_assets
    ADD CONSTRAINT publishing_version_assets_pkey PRIMARY KEY (version_id, asset_id);

-- Name: publishing_version_assets publishing_version_assets_version_id_public_key_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_version_assets
    ADD CONSTRAINT publishing_version_assets_version_id_public_key_key UNIQUE (version_id, public_key);

-- Name: publishing_versions publishing_versions_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_versions
    ADD CONSTRAINT publishing_versions_id_owner_id_key UNIQUE (id, owner_id);

-- Name: publishing_versions publishing_versions_id_post_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_versions
    ADD CONSTRAINT publishing_versions_id_post_id_owner_id_key UNIQUE (id, post_id, owner_id);

-- Name: publishing_versions publishing_versions_id_site_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_versions
    ADD CONSTRAINT publishing_versions_id_site_id_owner_id_key UNIQUE (id, site_id, owner_id);

-- Name: publishing_versions publishing_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_versions
    ADD CONSTRAINT publishing_versions_pkey PRIMARY KEY (id);

-- Name: publishing_versions publishing_versions_post_id_version_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_versions
    ADD CONSTRAINT publishing_versions_post_id_version_key UNIQUE (post_id, version);

-- Name: settings_preferences settings_preferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.settings_preferences
    ADD CONSTRAINT settings_preferences_pkey PRIMARY KEY (owner_id);

-- Name: agent_capture_grants_active; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_capture_grants_active ON public.agent_capture_grants USING btree (owner_id, conversation_id, session_digest) WHERE (revoked_at IS NULL);

-- Name: agent_checkpoint_expiration; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_checkpoint_expiration ON public.agent_workspace_checkpoints USING btree (expires_at) WHERE ((state)::text <> 'expired'::text);

-- Name: agent_conversation_document_reads_scope; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_conversation_document_reads_scope ON public.agent_conversation_document_reads USING btree (owner_id, conversation_id, touched_at);

-- Name: agent_conversation_messages_conv_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_conversation_messages_conv_idx ON public.agent_conversation_messages USING btree (owner_id, conversation_id, created_at, id);

-- Name: agent_conversation_messages_op_uidx; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX agent_conversation_messages_op_uidx ON public.agent_conversation_messages USING btree (owner_id, conversation_id, operation_id) WHERE (operation_id IS NOT NULL);

-- Name: agent_conversation_references_conv_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_conversation_references_conv_idx ON public.agent_conversation_references USING btree (owner_id, conversation_id, touched_at DESC, id);

-- Name: agent_conversations_owner_updated; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_conversations_owner_updated ON public.agent_conversations USING btree (owner_id, updated_at DESC, id);

-- Name: agent_episode_delivery_label_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_episode_delivery_label_idx ON public.agent_task_deliveries USING gin (lower((label)::text) public.gin_trgm_ops);

-- Name: agent_episode_owner_tasks_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_episode_owner_tasks_idx ON public.agent_tasks USING btree (owner_id, updated_at DESC, id) WHERE (status IN ('completed', 'blocked', 'cancelled'));

-- Name: agent_episode_task_text_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_episode_task_text_idx ON public.agent_tasks USING gin (lower(((((goal || ' '::text) || original_goal) || ' '::text) || COALESCE(answer, ''::text))) public.gin_trgm_ops) WHERE (status IN ('completed', 'blocked', 'cancelled'));

-- Name: agent_events_expiring_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_events_expiring_idx ON public.agent_events USING btree (conversation_id, expires_at, sequence DESC) WHERE (expires_at IS NOT NULL);

-- Name: agent_events_replay; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_events_replay ON public.agent_events USING btree (conversation_id, sequence);

-- Name: agent_execution_items_call; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_execution_items_call ON public.agent_execution_items USING btree (task_id, goal_revision, call_id, ordinal DESC);

-- Name: agent_execution_items_page; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_execution_items_page ON public.agent_execution_items USING btree (owner_id, task_id, ordinal DESC);

-- Name: agent_execution_results_expiry; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_execution_results_expiry ON public.agent_execution_results USING btree (expires_at);

-- Name: agent_external_operations_dispatch; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_external_operations_dispatch ON public.agent_external_operations USING btree (status, created_at);

-- Name: agent_external_operations_task_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_external_operations_task_idx ON public.agent_external_operations USING btree (task_id);

-- Name: agent_material_capture; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX agent_material_capture ON public.agent_task_materials USING btree (task_id, capture_id) WHERE (capture_id IS NOT NULL);

-- Name: agent_mcp_business_grants_active_uq; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX agent_mcp_business_grants_active_uq ON public.agent_mcp_business_grants USING btree (owner_id, connection_id, resource) WHERE (revoked_at IS NULL);

-- Name: agent_memories_active; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_memories_active ON public.agent_memories USING btree (owner_id, updated_at) WHERE (revoked_at IS NULL);

-- Name: agent_memories_active_preference_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX agent_memories_active_preference_key ON public.agent_memories USING btree (owner_id, preference_key) WHERE (revoked_at IS NULL);

-- Name: agent_memories_duplicate_text; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_memories_duplicate_text ON public.agent_memories USING btree (owner_id, scope, md5(btrim(content))) WHERE (revoked_at IS NULL);

-- Name: agent_memories_preference_history; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_memories_preference_history ON public.agent_memories USING btree (owner_id, preference_key, updated_at DESC);

-- Name: agent_memory_reviews_available; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_memory_reviews_available ON public.agent_memory_reviews USING btree (available_at, message_id) WHERE (finished_at IS NULL);

-- Name: agent_memory_reviews_expiry; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_memory_reviews_expiry ON public.agent_memory_reviews USING btree (source_created_at);

-- Name: agent_memory_reviews_owner_claim; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX agent_memory_reviews_owner_claim ON public.agent_memory_reviews USING btree (owner_id) WHERE (claim_token IS NOT NULL);

-- Name: agent_memory_reviews_owner_pending; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_memory_reviews_owner_pending ON public.agent_memory_reviews USING btree (owner_id, source_created_at, message_id) WHERE (finished_at IS NULL);

-- Name: agent_messages_activity_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_messages_activity_idx ON public.agent_conversation_messages USING btree (owner_id, created_at, conversation_id);

-- Name: agent_model_catalog_cursors_owner; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_model_catalog_cursors_owner ON public.agent_model_catalog_cursors USING btree (owner_id, expires_at);

-- Name: agent_model_profiles_owner_page; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_model_profiles_owner_page ON public.agent_model_profiles USING btree (owner_id, id) WHERE (NOT archived);

-- Name: agent_model_reservations_epoch; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_model_reservations_epoch ON public.agent_model_reservations USING btree (task_id, budget_epoch);

-- Name: agent_one_active_task; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX agent_one_active_task ON public.agent_tasks USING btree (conversation_id) WHERE ((status)::text = ANY (ARRAY[('running'::character varying)::text, ('stopping'::character varying)::text, ('waiting_confirmation'::character varying)::text]));

-- Name: agent_proposals_pending; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_proposals_pending ON public.agent_proposals USING btree (task_id, goal_revision) WHERE ((status)::text = 'pending'::text);

-- Name: agent_requests_activity_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_requests_activity_idx ON public.agent_model_request_bindings USING btree (owner_id, created_at);

-- Name: agent_runs_running_lease_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_runs_running_lease_idx ON public.agent_runs USING btree (lease_until) WHERE ((status)::text = 'running'::text);

-- Name: agent_sandbox_cleanup; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_sandbox_cleanup ON public.agent_sandbox_runs USING btree (updated_at) WHERE ((status)::text = ANY (ARRAY[('creating'::character varying)::text, ('running'::character varying)::text, ('idle'::character varying)::text, ('closing'::character varying)::text, ('unknown'::character varying)::text]));

-- Name: agent_sandbox_commands_goal_order_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_sandbox_commands_goal_order_idx ON public.agent_sandbox_commands USING btree (owner_id, task_id, goal_revision, created_at, call_id);

-- Name: agent_sandbox_idle_lookup; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_sandbox_idle_lookup ON public.agent_sandbox_runs USING btree (owner_id, conversation_id) WHERE ((status)::text = 'idle'::text);

-- Name: agent_sandbox_latest_task; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_sandbox_latest_task ON public.agent_sandbox_runs USING btree (task_id, created_at DESC, id DESC);

-- Name: agent_sandbox_owner_slot; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX agent_sandbox_owner_slot ON public.agent_sandbox_runs USING btree (owner_id) WHERE ((status)::text = ANY (ARRAY[('creating'::character varying)::text, ('running'::character varying)::text, ('idle'::character varying)::text, ('closing'::character varying)::text, ('unknown'::character varying)::text]));

-- Name: agent_sandbox_run_commands; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_sandbox_run_commands ON public.agent_sandbox_commands USING btree (owner_id, sandbox_run_id, created_at, call_id);

-- Name: agent_schedules_account_page; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_schedules_account_page ON public.agent_schedules USING btree (owner_id, created_at DESC, id);

-- Name: agent_schedules_conversation; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_schedules_conversation ON public.agent_schedules USING btree (owner_id, conversation_id, created_at);

-- Name: agent_schedules_due; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_schedules_due ON public.agent_schedules USING btree (next_run_at, id) WHERE ((status)::text = 'active'::text);

-- Name: agent_scope_session_state_session_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_scope_session_state_session_idx ON public.agent_scope_session_state USING btree (session_id);

-- Name: agent_skills_bundle_asset_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_skills_bundle_asset_idx ON public.agent_skills USING btree (owner_id, bundle_asset_id);

-- Name: agent_skills_owner_updated_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_skills_owner_updated_idx ON public.agent_skills USING btree (owner_id, updated_at DESC);

-- Name: agent_stream_messages_open_goal_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_stream_messages_open_goal_idx ON public.agent_stream_messages USING btree (task_id, goal_revision, ordinal DESC) WHERE (closed_sequence IS NULL);

-- Name: agent_stream_messages_owner_task; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_stream_messages_owner_task ON public.agent_stream_messages USING btree (owner_id, task_id, ordinal);

-- Name: agent_task_deliveries_task_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_task_deliveries_task_idx ON public.agent_task_deliveries USING btree (owner_id, task_id, goal_revision, ordinal);

-- Name: agent_task_material_reads_source_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_task_material_reads_source_idx ON public.agent_task_material_reads USING btree (owner_id, source_task_id, material_id);

-- Name: agent_task_mcp_business_call_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_task_mcp_business_call_idx ON public.agent_task_mcp_business_access USING btree (owner_id, task_id, goal_revision, connection_id, tool_name);

-- Name: agent_tasks_activity_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_tasks_activity_idx ON public.agent_tasks USING btree (owner_id, created_at, conversation_id);

-- Name: agent_tasks_conversation_created_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_tasks_conversation_created_idx ON public.agent_tasks USING btree (conversation_id, created_at, id);

-- Name: agent_tasks_queue; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_tasks_queue ON public.agent_tasks USING btree (conversation_id, created_at, id) WHERE ((status)::text = ANY (ARRAY[('queued'::character varying)::text, ('running'::character varying)::text, ('stopping'::character varying)::text]));

-- Name: agent_tool_attempts_task_run_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_tool_attempts_task_run_idx ON public.agent_tool_attempts USING btree (task_id, run_id);

-- Name: agent_workspace_checkpoints_saved_lookup_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_workspace_checkpoints_saved_lookup_idx ON public.agent_workspace_checkpoints USING btree (task_id, owner_id, goal_revision, created_at DESC, id DESC) WHERE ((state)::text = 'saved'::text);

-- Name: agent_workspace_output_versions_asset_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_workspace_output_versions_asset_idx ON public.agent_workspace_output_versions USING btree (asset_id, owner_id);

-- Name: agent_workspace_outputs_task_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_workspace_outputs_task_idx ON public.agent_workspace_outputs USING btree (owner_id, task_id, goal_revision, updated_at DESC);

-- Name: asset_direct_uploads_cleanup_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX asset_direct_uploads_cleanup_idx ON public.asset_direct_uploads USING btree (expires_at, asset_id) WHERE ((status)::text <> 'completed'::text);

-- Name: asset_direct_uploads_owner_pending_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX asset_direct_uploads_owner_pending_idx ON public.asset_direct_uploads USING btree (owner_id, expires_at) WHERE ((status)::text = 'pending'::text);

-- Name: asset_ephemeral_due; Type: INDEX; Schema: public; Owner: -

CREATE INDEX asset_ephemeral_due ON public.asset_ephemeral_objects USING btree (expires_at, id) WHERE ((state)::text = 'stored'::text);

-- Name: asset_orphan_temporary_uploads; Type: INDEX; Schema: public; Owner: -

CREATE INDEX asset_orphan_temporary_uploads ON public.asset_upload_requests USING btree (created_at, asset_id) WHERE (((prepared ->> 'objectKey'::text) ~~ 'agent/%/conversations/%/tasks/%/runs/%'::text) OR ((prepared ->> 'objectKey'::text) ~~ 'agent/%/conversations/%/tasks/%/snapshots/%'::text));

-- Name: asset_run_cleanup_due; Type: INDEX; Schema: public; Owner: -

CREATE INDEX asset_run_cleanup_due ON public.asset_ephemeral_objects USING btree (GREATEST(expires_at, COALESCE(cleanup_after, expires_at)), id) WHERE (((state)::text = 'stored'::text) AND (split_part((object_key)::text, '/'::text, 7) = 'runs'::text));

-- Name: asset_unsettled_run_uploads; Type: INDEX; Schema: public; Owner: -

CREATE INDEX asset_unsettled_run_uploads ON public.asset_upload_requests USING btree (temporary_after, asset_id) WHERE (((managed_state)::text = 'pending'::text) AND ((temporary_area)::text = 'runs'::text));

-- Name: asset_upload_managed_destination; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX asset_upload_managed_destination ON public.asset_upload_requests USING btree (managed_key) WHERE (managed_key IS NOT NULL);

-- Name: assets_owner_created_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX assets_owner_created_idx ON public.assets USING btree (owner_id, created_at DESC, id);

-- Name: capture_enrichments_caption_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX capture_enrichments_caption_trgm_idx ON public.capture_enrichments USING gin (lower(COALESCE(image_caption, ''::text)) public.gin_trgm_ops) WHERE (image_caption IS NOT NULL);

-- Name: capture_enrichments_pending_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX capture_enrichments_pending_idx ON public.capture_enrichments USING btree (next_attempt_at NULLS FIRST, updated_at, capture_id) WHERE ((status)::text = 'pending'::text);

-- Name: capture_enrichments_summary_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX capture_enrichments_summary_trgm_idx ON public.capture_enrichments USING gin (lower(COALESCE(summary, ''::text)) public.gin_trgm_ops) WHERE (summary IS NOT NULL);

-- Name: capture_entries_body_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX capture_entries_body_trgm_idx ON public.capture_entries USING gin (lower(body) public.gin_trgm_ops);

-- Name: capture_entries_capture_order_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX capture_entries_capture_order_idx ON public.capture_entries USING btree (owner_id, capture_id, created_at, id);

-- Name: capture_snapshots_description_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX capture_snapshots_description_trgm_idx ON public.capture_snapshots USING gin (lower(COALESCE(description, ''::text)) public.gin_trgm_ops) WHERE (description IS NOT NULL);

-- Name: capture_snapshots_pending_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX capture_snapshots_pending_idx ON public.capture_snapshots USING btree (next_attempt_at NULLS FIRST, updated_at, capture_id) WHERE ((status)::text = 'pending'::text);

-- Name: capture_snapshots_readable_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX capture_snapshots_readable_trgm_idx ON public.capture_snapshots USING gin (lower(COALESCE(readable_markdown, ''::text)) public.gin_trgm_ops) WHERE (readable_markdown IS NOT NULL);

-- Name: capture_snapshots_title_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX capture_snapshots_title_trgm_idx ON public.capture_snapshots USING gin (lower(COALESCE(title, ''::text)) public.gin_trgm_ops) WHERE (title IS NOT NULL);

-- Name: capture_tag_links_owner_capture_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX capture_tag_links_owner_capture_idx ON public.capture_tag_links USING btree (owner_id, capture_id, origin);

-- Name: capture_tag_links_owner_tag_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX capture_tag_links_owner_tag_idx ON public.capture_tag_links USING btree (owner_id, tag_id, capture_id);

-- Name: capture_tags_name_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX capture_tags_name_trgm_idx ON public.capture_tags USING gin (lower((name)::text) public.gin_trgm_ops);

-- Name: capture_tags_owner_name_idx; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX capture_tags_owner_name_idx ON public.capture_tags USING btree (owner_id, lower((name)::text));

-- Name: captures_activity_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX captures_activity_idx ON public.captures USING btree (owner_id, created_at, id) WHERE (trashed_at IS NULL);

-- Name: captures_owner_active_stream_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX captures_owner_active_stream_idx ON public.captures USING btree (owner_id, archived, pinned DESC, created_at DESC, id DESC) WHERE (trashed_at IS NULL);

-- Name: captures_owner_kind_active_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX captures_owner_kind_active_idx ON public.captures USING btree (owner_id, kind, created_at DESC, id DESC) WHERE (trashed_at IS NULL);

-- Name: captures_owner_source_url_active_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX captures_owner_source_url_active_idx ON public.captures USING btree (owner_id, source_url) WHERE ((trashed_at IS NULL) AND (source_url IS NOT NULL));

-- Name: captures_owner_trashed_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX captures_owner_trashed_idx ON public.captures USING btree (owner_id, trashed_at DESC, id DESC) WHERE (trashed_at IS NOT NULL);

-- Name: captures_raw_text_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX captures_raw_text_trgm_idx ON public.captures USING gin (lower(raw_text) public.gin_trgm_ops) WHERE (trashed_at IS NULL);

-- Name: captures_source_hostname_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX captures_source_hostname_trgm_idx ON public.captures USING gin (lower(COALESCE(source_hostname, ''::text)) public.gin_trgm_ops) WHERE (trashed_at IS NULL);

-- Name: captures_title_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX captures_title_trgm_idx ON public.captures USING gin (lower(COALESCE(title, ''::text)) public.gin_trgm_ops) WHERE (trashed_at IS NULL);

-- Name: identity_device_authorizations_expiry; Type: INDEX; Schema: public; Owner: -

CREATE INDEX identity_device_authorizations_expiry ON public.identity_device_authorizations USING btree (expires_at);

-- Name: identity_device_sessions_owner_time; Type: INDEX; Schema: public; Owner: -

CREATE INDEX identity_device_sessions_owner_time ON public.identity_device_sessions USING btree (owner_id, created_at DESC, id);

-- Name: idx_agent_conversation_compactions_conv_created; Type: INDEX; Schema: public; Owner: -

CREATE INDEX idx_agent_conversation_compactions_conv_created ON public.agent_conversation_compactions USING btree (owner_id, conversation_id, created_at DESC);

-- Name: idx_agent_delegated_task_steps_task_step; Type: INDEX; Schema: public; Owner: -

CREATE INDEX idx_agent_delegated_task_steps_task_step ON public.agent_delegated_task_steps USING btree (delegated_task_id, step_no);

-- Name: idx_agent_model_reservations_task_settled_tokens; Type: INDEX; Schema: public; Owner: -

CREATE INDEX idx_agent_model_reservations_task_settled_tokens ON public.agent_model_reservations USING btree (task_id) INCLUDE (input_tokens, cached_tokens) WHERE ((settled = true) AND (input_tokens IS NOT NULL) AND (input_tokens > 0));

-- Name: knowledge_document_attachments_order_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX knowledge_document_attachments_order_idx ON public.knowledge_document_attachments USING btree (owner_id, document_id, created_at, asset_id);

-- Name: knowledge_document_blocks_text_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX knowledge_document_blocks_text_trgm_idx ON public.knowledge_document_blocks USING gin (lower(text) public.gin_trgm_ops);

-- Name: knowledge_document_links_target; Type: INDEX; Schema: public; Owner: -

CREATE INDEX knowledge_document_links_target ON public.knowledge_document_links USING btree (owner_id, target_document_id);

-- Name: knowledge_document_tags_owner_tag_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX knowledge_document_tags_owner_tag_idx ON public.knowledge_document_tags USING btree (owner_id, tag_id, document_id);

-- Name: knowledge_documents_owner_active_created_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX knowledge_documents_owner_active_created_idx ON public.knowledge_documents USING btree (owner_id, created_at, id) WHERE (trashed_at IS NULL);

-- Name: knowledge_documents_owner_trashed_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX knowledge_documents_owner_trashed_idx ON public.knowledge_documents USING btree (owner_id, trashed_at DESC, id) WHERE (trashed_at IS NOT NULL);

-- Name: knowledge_documents_owner_updated_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX knowledge_documents_owner_updated_idx ON public.knowledge_documents USING btree (owner_id, updated_at DESC, id);

-- Name: knowledge_documents_search_text_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX knowledge_documents_search_text_trgm_idx ON public.knowledge_documents USING gin (lower(search_text) public.gin_trgm_ops) WHERE (trashed_at IS NULL);

-- Name: knowledge_documents_title_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX knowledge_documents_title_trgm_idx ON public.knowledge_documents USING gin (lower(title) public.gin_trgm_ops) WHERE (trashed_at IS NULL);

-- Name: knowledge_navigation_state_favorites_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX knowledge_navigation_state_favorites_idx ON public.knowledge_document_navigation_state USING btree (owner_id, favorited_at DESC, document_id DESC) WHERE (favorited_at IS NOT NULL);

-- Name: knowledge_navigation_state_recent_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX knowledge_navigation_state_recent_idx ON public.knowledge_document_navigation_state USING btree (owner_id, visited_at DESC, document_id DESC) WHERE (visited_at IS NOT NULL);

-- Name: knowledge_tags_name_trgm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX knowledge_tags_name_trgm_idx ON public.knowledge_tags USING gin (lower((name)::text) public.gin_trgm_ops);

-- Name: knowledge_tags_owner_name_idx; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX knowledge_tags_owner_name_idx ON public.knowledge_tags USING btree (owner_id, lower((name)::text));

-- Name: knowledge_versions_activity_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX knowledge_versions_activity_idx ON public.knowledge_document_versions USING btree (owner_id, saved_at, document_id);

-- Name: publishing_public_posts; Type: INDEX; Schema: public; Owner: -

CREATE INDEX publishing_public_posts ON public.publishing_posts USING btree (site_id, published_at, id) WHERE (current_version_id IS NOT NULL);

-- Name: publishing_site_versions; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX publishing_site_versions ON public.publishing_versions USING btree (site_id, version) WHERE (post_id IS NULL);

-- Name: uq_agent_delegated_tasks_active_fp; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX uq_agent_delegated_tasks_active_fp ON public.agent_delegated_tasks USING btree (parent_task_id, goal_revision, fingerprint) WHERE (status IN ('running', 'succeeded'));

-- Name: agent_budget_limit(character varying, character varying); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.agent_budget_limit(task character varying, metric character varying) RETURNS integer
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE activated boolean; value integer;
BEGIN
 IF metric IS NULL OR metric NOT IN ('model','tools','millis') THEN
  RAISE EXCEPTION 'Unknown agent budget metric' USING ERRCODE='22023';
 END IF;
 SELECT (p.snapshot->'limits'->>CASE metric WHEN 'model' THEN 'modelRequests' WHEN 'tools' THEN 'toolCalls' ELSE 'activeMillis' END)::integer
 INTO value FROM agent_tasks t JOIN agent_execution_policies p ON p.task_id=t.id AND p.budget_epoch=t.budget_epoch WHERE t.id=task;
 IF value IS NOT NULL THEN RETURN value; END IF;
 SELECT COALESCE((SELECT a.activated FROM agent_task_sandbox a WHERE task_id=task),false) INTO activated;
 RETURN CASE metric
 WHEN 'model' THEN CASE WHEN activated THEN 30 ELSE 12 END
 WHEN 'tools' THEN CASE WHEN activated THEN 80 ELSE 32 END
 WHEN 'millis' THEN CASE WHEN activated THEN 600000 ELSE 300000 END END;
END
$$;

-- Name: agent_clear_in_flight_model_request(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.agent_clear_in_flight_model_request() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF NEW.status <> 'running' THEN NEW.in_flight_model_request := NULL; END IF;
 RETURN NEW;
END $$;

-- Name: agent_index_material_reference(public.agent_task_materials); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.agent_index_material_reference(material public.agent_task_materials) RETURNS void
    LANGUAGE sql
    AS $$
    INSERT INTO public.agent_conversation_references (
        id, owner_id, conversation_id, ref_type, object_key, source_task_id,
        goal_revision, version_label, title, ref_json, touched_at
    )
    SELECT gen_random_uuid()::text, material.owner_id, task.conversation_id, 'material',
           material.task_id || ':' || material.id, material.task_id,
           0, 'r' || material.revision, COALESCE(NULLIF(left(material.title, 300), ''), material.id),
           jsonb_build_object('refType', 'material', 'sourceTaskId', material.task_id,
                              'materialId', material.id, 'sha256', material.sha256),
           material.last_touched_at
    FROM public.agent_tasks task
    WHERE task.id = material.task_id AND task.owner_id = material.owner_id
    ON CONFLICT (owner_id, conversation_id, ref_type, object_key) DO NOTHING
$$;

-- Name: agent_index_output_reference(public.agent_workspace_outputs); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.agent_index_output_reference(output public.agent_workspace_outputs) RETURNS void
    LANGUAGE sql
    AS $$
    INSERT INTO public.agent_conversation_references (
        id, owner_id, conversation_id, ref_type, object_key, source_task_id,
        goal_revision, version_label, title, status, ref_json, touched_at
    )
    SELECT gen_random_uuid()::text, output.owner_id, output.conversation_id, 'output',
           output.id || ':v' || output.version, output.task_id, output.goal_revision,
           'v' || output.version, output.file_name, output.role,
           jsonb_build_object('refType', 'output', 'sourceTaskId', output.task_id,
                              'outputId', output.id, 'version', output.version,
                              'sha256', output.sha256, 'relativePath', output.relative_path),
           output.updated_at
    FROM public.agent_tasks task
    WHERE task.id = output.task_id AND task.owner_id = output.owner_id
      AND task.conversation_id = output.conversation_id
    ON CONFLICT (owner_id, conversation_id, ref_type, object_key) DO UPDATE
    SET title = EXCLUDED.title, status = EXCLUDED.status, ref_json = EXCLUDED.ref_json,
        touched_at = EXCLUDED.touched_at
$$;

-- Name: agent_record_material_reference(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.agent_record_material_reference() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    PERFORM public.agent_index_material_reference(NEW);
    RETURN NULL;
END;
$$;

-- Name: agent_record_output_reference(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.agent_record_output_reference() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    PERFORM public.agent_index_output_reference(NEW);
    RETURN NULL;
END;
$$;

-- Name: agent_record_workspace_output_version(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.agent_record_workspace_output_version() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.version = OLD.version THEN
            -- Explicit publish may promote the current row with the same bytes.
            IF (NEW.asset_id, NEW.sha256, NEW.size, NEW.content_type)
                IS DISTINCT FROM (OLD.asset_id, OLD.sha256, OLD.size, OLD.content_type) THEN
                RAISE EXCEPTION 'Workspace output version content cannot change'
                    USING ERRCODE = 'check_violation';
            END IF;
            RETURN NULL;
        END IF;
        IF NEW.version <> OLD.version + 1 THEN
            RAISE EXCEPTION 'Workspace output version must advance by one'
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    INSERT INTO public.agent_workspace_output_versions (
        output_id, owner_id, version, sandbox_run_id, relative_path, workspace_path, role, file_name,
        content_type, size, sha256, asset_id, source_kind, parent_output_id, created_at, updated_at
    ) VALUES (
        NEW.id, NEW.owner_id, NEW.version, NEW.sandbox_run_id, NEW.relative_path, NEW.workspace_path,
        NEW.role, NEW.file_name, NEW.content_type, NEW.size, NEW.sha256, NEW.asset_id,
        NEW.source_kind, NEW.parent_output_id, NEW.created_at, NEW.updated_at
    );
    RETURN NULL;
END;
$$;

-- Name: agent_tasks agent_clear_in_flight_model_request_trigger; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER agent_clear_in_flight_model_request_trigger BEFORE UPDATE OF status ON public.agent_tasks FOR EACH ROW EXECUTE FUNCTION public.agent_clear_in_flight_model_request();

-- Name: agent_task_materials agent_record_material_reference; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER agent_record_material_reference AFTER INSERT ON public.agent_task_materials FOR EACH ROW EXECUTE FUNCTION public.agent_record_material_reference();

-- Name: agent_workspace_outputs agent_record_output_reference; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER agent_record_output_reference AFTER INSERT OR UPDATE OF version, sha256, file_name, role ON public.agent_workspace_outputs FOR EACH ROW EXECUTE FUNCTION public.agent_record_output_reference();

-- Name: agent_workspace_outputs agent_record_workspace_output_version; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER agent_record_workspace_output_version AFTER INSERT OR UPDATE ON public.agent_workspace_outputs FOR EACH ROW EXECUTE FUNCTION public.agent_record_workspace_output_version();

-- Name: agent_capture_grants agent_capture_grants_conversation_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_capture_grants
    ADD CONSTRAINT agent_capture_grants_conversation_id_owner_id_fkey FOREIGN KEY (conversation_id, owner_id) REFERENCES public.agent_conversations(id, owner_id);

-- Name: agent_conversation_compactions agent_conversation_compactions_anchor_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_compactions
    ADD CONSTRAINT agent_conversation_compactions_anchor_task_id_fkey FOREIGN KEY (anchor_task_id) REFERENCES public.agent_tasks(id) ON DELETE SET NULL;

-- Name: agent_conversation_compactions agent_conversation_compactions_conversation_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_compactions
    ADD CONSTRAINT agent_conversation_compactions_conversation_id_owner_id_fkey FOREIGN KEY (conversation_id, owner_id) REFERENCES public.agent_conversations(id, owner_id) ON DELETE CASCADE;

-- Name: agent_conversation_compactions agent_conversation_compactions_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_compactions
    ADD CONSTRAINT agent_conversation_compactions_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.agent_conversation_messages(id) ON DELETE CASCADE;

-- Name: agent_conversation_document_reads agent_conversation_document_reads_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_document_reads
    ADD CONSTRAINT agent_conversation_document_reads_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.agent_conversations(id);

-- Name: agent_conversation_document_reads agent_conversation_document_reads_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_document_reads
    ADD CONSTRAINT agent_conversation_document_reads_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_conversation_document_reads agent_conversation_document_reads_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_document_reads
    ADD CONSTRAINT agent_conversation_document_reads_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_conversation_messages agent_conversation_messages_conv_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_messages
    ADD CONSTRAINT agent_conversation_messages_conv_fkey FOREIGN KEY (conversation_id, owner_id) REFERENCES public.agent_conversations(id, owner_id);

-- Name: agent_conversation_messages agent_conversation_messages_linked_task_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_messages
    ADD CONSTRAINT agent_conversation_messages_linked_task_fkey FOREIGN KEY (linked_task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_conversation_messages agent_conversation_messages_target_task_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_messages
    ADD CONSTRAINT agent_conversation_messages_target_task_fkey FOREIGN KEY (target_task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_conversation_model_operations agent_conversation_model_operations_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_model_operations
    ADD CONSTRAINT agent_conversation_model_operations_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.agent_conversations(id);

-- Name: agent_conversation_model_operations agent_conversation_model_operations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_model_operations
    ADD CONSTRAINT agent_conversation_model_operations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_conversation_model_selections agent_conversation_model_selections_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_model_selections
    ADD CONSTRAINT agent_conversation_model_selections_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.agent_conversations(id);

-- Name: agent_conversation_model_selections agent_conversation_model_selections_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_model_selections
    ADD CONSTRAINT agent_conversation_model_selections_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_conversation_references agent_conversation_references_conv_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_references
    ADD CONSTRAINT agent_conversation_references_conv_fkey FOREIGN KEY (conversation_id, owner_id) REFERENCES public.agent_conversations(id, owner_id);

-- Name: agent_conversations agent_conversations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversations
    ADD CONSTRAINT agent_conversations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_delegated_task_steps agent_delegated_task_steps_delegated_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_delegated_task_steps
    ADD CONSTRAINT agent_delegated_task_steps_delegated_task_id_fkey FOREIGN KEY (delegated_task_id) REFERENCES public.agent_delegated_tasks(id) ON DELETE CASCADE;

-- Name: agent_delegated_task_steps agent_delegated_task_steps_parent_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_delegated_task_steps
    ADD CONSTRAINT agent_delegated_task_steps_parent_task_id_owner_id_fkey FOREIGN KEY (parent_task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_delegated_tasks agent_delegated_tasks_parent_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_delegated_tasks
    ADD CONSTRAINT agent_delegated_tasks_parent_task_id_owner_id_fkey FOREIGN KEY (parent_task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_delegated_tasks agent_delegated_tasks_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_delegated_tasks
    ADD CONSTRAINT agent_delegated_tasks_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.agent_runs(id);

-- Name: agent_delegation_calls agent_delegation_calls_parent_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_delegation_calls
    ADD CONSTRAINT agent_delegation_calls_parent_task_id_owner_id_fkey FOREIGN KEY (parent_task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_events agent_events_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_events
    ADD CONSTRAINT agent_events_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.agent_conversations(id);

-- Name: agent_events agent_events_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_events
    ADD CONSTRAINT agent_events_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_execution_items agent_execution_items_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_items
    ADD CONSTRAINT agent_execution_items_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.agent_runs(id);

-- Name: agent_execution_items agent_execution_items_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_items
    ADD CONSTRAINT agent_execution_items_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_execution_policies agent_execution_policies_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_policies
    ADD CONSTRAINT agent_execution_policies_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_execution_results agent_execution_results_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_results
    ADD CONSTRAINT agent_execution_results_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_execution_results agent_execution_results_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_results
    ADD CONSTRAINT agent_execution_results_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_execution_settings_operations agent_execution_settings_operations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_settings_operations
    ADD CONSTRAINT agent_execution_settings_operations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_execution_settings agent_execution_settings_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_execution_settings
    ADD CONSTRAINT agent_execution_settings_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_external_operations agent_external_operations_connection_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_external_operations
    ADD CONSTRAINT agent_external_operations_connection_id_owner_id_fkey FOREIGN KEY (connection_id, owner_id) REFERENCES public.agent_mcp_connections(id, owner_id);

-- Name: agent_external_operations agent_external_operations_proposal_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_external_operations
    ADD CONSTRAINT agent_external_operations_proposal_id_owner_id_fkey FOREIGN KEY (proposal_id, owner_id) REFERENCES public.agent_proposals(id, owner_id);

-- Name: agent_external_operations agent_external_operations_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_external_operations
    ADD CONSTRAINT agent_external_operations_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_fork_messages agent_fork_messages_conversation_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_fork_messages
    ADD CONSTRAINT agent_fork_messages_conversation_id_owner_id_fkey FOREIGN KEY (conversation_id, owner_id) REFERENCES public.agent_conversations(id, owner_id) ON DELETE CASCADE;

-- Name: agent_mcp_business_grants agent_mcp_business_grants_connection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_business_grants
    ADD CONSTRAINT agent_mcp_business_grants_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.agent_mcp_connections(id);

-- Name: agent_mcp_business_grants agent_mcp_business_grants_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_business_grants
    ADD CONSTRAINT agent_mcp_business_grants_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_mcp_calls agent_mcp_calls_connection_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_calls
    ADD CONSTRAINT agent_mcp_calls_connection_id_owner_id_fkey FOREIGN KEY (connection_id, owner_id) REFERENCES public.agent_mcp_connections(id, owner_id);

-- Name: agent_mcp_calls agent_mcp_calls_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_calls
    ADD CONSTRAINT agent_mcp_calls_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.agent_runs(id);

-- Name: agent_mcp_calls agent_mcp_calls_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_calls
    ADD CONSTRAINT agent_mcp_calls_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_mcp_connections agent_mcp_connections_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_connections
    ADD CONSTRAINT agent_mcp_connections_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_mcp_oauth_states agent_mcp_oauth_states_connection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_oauth_states
    ADD CONSTRAINT agent_mcp_oauth_states_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.agent_mcp_connections(id) ON DELETE CASCADE;

-- Name: agent_memories agent_memories_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_memories agent_memories_source_conversation_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_source_conversation_id_owner_id_fkey FOREIGN KEY (source_conversation_id, owner_id) REFERENCES public.agent_conversations(id, owner_id);

-- Name: agent_memories agent_memories_source_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_source_task_id_fkey FOREIGN KEY (source_task_id) REFERENCES public.agent_tasks(id) ON DELETE SET NULL;

-- Name: agent_memory_operations agent_memory_operations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memory_operations
    ADD CONSTRAINT agent_memory_operations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_memory_reviews agent_memory_reviews_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memory_reviews
    ADD CONSTRAINT agent_memory_reviews_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.agent_conversation_messages(id) ON DELETE CASCADE;

-- Name: agent_memory_reviews agent_memory_reviews_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memory_reviews
    ADD CONSTRAINT agent_memory_reviews_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_memory_settings agent_memory_settings_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memory_settings
    ADD CONSTRAINT agent_memory_settings_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_catalog_cursors agent_model_catalog_cursors_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_catalog_cursors
    ADD CONSTRAINT agent_model_catalog_cursors_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_catalogs agent_model_catalogs_default_profile_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_catalogs
    ADD CONSTRAINT agent_model_catalogs_default_profile_id_owner_id_fkey FOREIGN KEY (default_profile_id, owner_id) REFERENCES public.agent_model_profiles(id, owner_id);

-- Name: agent_model_catalogs agent_model_catalogs_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_catalogs
    ADD CONSTRAINT agent_model_catalogs_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_configuration_versions agent_model_configuration_versions_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_configuration_versions
    ADD CONSTRAINT agent_model_configuration_versions_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_private_context agent_model_private_context_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_private_context
    ADD CONSTRAINT agent_model_private_context_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.agent_conversations(id);

-- Name: agent_model_private_context agent_model_private_context_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_private_context
    ADD CONSTRAINT agent_model_private_context_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_profile_operations agent_model_profile_operations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_profile_operations
    ADD CONSTRAINT agent_model_profile_operations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_profile_versions agent_model_profile_versions_profile_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_profile_versions
    ADD CONSTRAINT agent_model_profile_versions_profile_id_owner_id_fkey FOREIGN KEY (profile_id, owner_id) REFERENCES public.agent_model_profiles(id, owner_id);

-- Name: agent_model_profile_versions agent_model_profile_versions_version_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_profile_versions
    ADD CONSTRAINT agent_model_profile_versions_version_id_owner_id_fkey FOREIGN KEY (version_id, owner_id) REFERENCES public.agent_model_configuration_versions(id, owner_id);

-- Name: agent_model_profiles agent_model_profiles_current_version_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_profiles
    ADD CONSTRAINT agent_model_profiles_current_version_id_owner_id_fkey FOREIGN KEY (current_version_id, owner_id) REFERENCES public.agent_model_configuration_versions(id, owner_id);

-- Name: agent_model_profiles agent_model_profiles_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_profiles
    ADD CONSTRAINT agent_model_profiles_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_profiles agent_model_profiles_provider_fk; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_profiles
    ADD CONSTRAINT agent_model_profiles_provider_fk FOREIGN KEY (provider_id, owner_id) REFERENCES public.agent_model_providers(id, owner_id);

-- Name: agent_model_providers agent_model_provider_current_fk; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_providers
    ADD CONSTRAINT agent_model_provider_current_fk FOREIGN KEY (current_version_id, owner_id, id) REFERENCES public.agent_model_provider_versions(id, owner_id, provider_id) DEFERRABLE INITIALLY DEFERRED;

-- Name: agent_model_provider_operations agent_model_provider_operations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_provider_operations
    ADD CONSTRAINT agent_model_provider_operations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_provider_versions agent_model_provider_versions_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_provider_versions
    ADD CONSTRAINT agent_model_provider_versions_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_provider_versions agent_model_provider_versions_provider_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_provider_versions
    ADD CONSTRAINT agent_model_provider_versions_provider_id_owner_id_fkey FOREIGN KEY (provider_id, owner_id) REFERENCES public.agent_model_providers(id, owner_id);

-- Name: agent_model_providers agent_model_providers_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_providers
    ADD CONSTRAINT agent_model_providers_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_request_bindings agent_model_request_bindings_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_request_bindings
    ADD CONSTRAINT agent_model_request_bindings_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_request_bindings agent_model_request_bindings_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_request_bindings
    ADD CONSTRAINT agent_model_request_bindings_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.agent_runs(id);

-- Name: agent_model_request_bindings agent_model_request_bindings_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_request_bindings
    ADD CONSTRAINT agent_model_request_bindings_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_model_reservations agent_model_reservations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_reservations
    ADD CONSTRAINT agent_model_reservations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_reservations agent_model_reservations_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_reservations
    ADD CONSTRAINT agent_model_reservations_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.agent_runs(id);

-- Name: agent_model_reservations agent_model_reservations_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_reservations
    ADD CONSTRAINT agent_model_reservations_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_operations agent_operations_proposal_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_operations
    ADD CONSTRAINT agent_operations_proposal_id_owner_id_fkey FOREIGN KEY (proposal_id, owner_id) REFERENCES public.agent_proposals(id, owner_id);

-- Name: agent_preference_observations agent_preference_observations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_preference_observations
    ADD CONSTRAINT agent_preference_observations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_preference_observations agent_preference_observations_source_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_preference_observations
    ADD CONSTRAINT agent_preference_observations_source_message_id_fkey FOREIGN KEY (source_message_id) REFERENCES public.agent_conversation_messages(id) ON DELETE CASCADE;

-- Name: agent_preference_observations agent_preference_observations_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_preference_observations
    ADD CONSTRAINT agent_preference_observations_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id) ON DELETE CASCADE;

-- Name: agent_proposals agent_proposals_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_proposals
    ADD CONSTRAINT agent_proposals_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES public.assets(id);

-- Name: agent_proposals agent_proposals_delivery_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_proposals
    ADD CONSTRAINT agent_proposals_delivery_id_fkey FOREIGN KEY (delivery_id) REFERENCES public.agent_task_deliveries(id);

-- Name: agent_proposals agent_proposals_grant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_proposals
    ADD CONSTRAINT agent_proposals_grant_id_fkey FOREIGN KEY (grant_id) REFERENCES public.agent_capture_grants(id);

-- Name: agent_proposals agent_proposals_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_proposals
    ADD CONSTRAINT agent_proposals_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.agent_runs(id);

-- Name: agent_proposals agent_proposals_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_proposals
    ADD CONSTRAINT agent_proposals_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_runs agent_runs_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_runs
    ADD CONSTRAINT agent_runs_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_sandbox_commands agent_sandbox_commands_sandbox_run_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_sandbox_commands
    ADD CONSTRAINT agent_sandbox_commands_sandbox_run_id_owner_id_fkey FOREIGN KEY (sandbox_run_id, owner_id) REFERENCES public.agent_sandbox_runs(id, owner_id);

-- Name: agent_sandbox_commands agent_sandbox_commands_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_sandbox_commands
    ADD CONSTRAINT agent_sandbox_commands_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_sandbox_runs agent_sandbox_runs_agent_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_sandbox_runs
    ADD CONSTRAINT agent_sandbox_runs_agent_run_id_fkey FOREIGN KEY (agent_run_id) REFERENCES public.agent_runs(id);

-- Name: agent_sandbox_runs agent_sandbox_runs_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_sandbox_runs
    ADD CONSTRAINT agent_sandbox_runs_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_schedule_calls agent_schedule_calls_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_schedule_calls
    ADD CONSTRAINT agent_schedule_calls_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_schedule_occurrences agent_schedule_occurrences_schedule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_schedule_occurrences
    ADD CONSTRAINT agent_schedule_occurrences_schedule_id_fkey FOREIGN KEY (schedule_id) REFERENCES public.agent_schedules(id);

-- Name: agent_schedule_occurrences agent_schedule_occurrences_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_schedule_occurrences
    ADD CONSTRAINT agent_schedule_occurrences_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_schedules agent_schedules_conversation_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_schedules
    ADD CONSTRAINT agent_schedules_conversation_id_owner_id_fkey FOREIGN KEY (conversation_id, owner_id) REFERENCES public.agent_conversations(id, owner_id);

-- Name: agent_schedules agent_schedules_created_by_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_schedules
    ADD CONSTRAINT agent_schedules_created_by_task_id_owner_id_fkey FOREIGN KEY (created_by_task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_skill_preferences agent_skill_preferences_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_skill_preferences
    ADD CONSTRAINT agent_skill_preferences_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_skills agent_skills_bundle_asset_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_skills
    ADD CONSTRAINT agent_skills_bundle_asset_fkey FOREIGN KEY (bundle_asset_id, owner_id) REFERENCES public.assets(id, owner_id);

-- Name: agent_skills agent_skills_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_skills
    ADD CONSTRAINT agent_skills_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_stream_batches agent_stream_batches_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_stream_batches
    ADD CONSTRAINT agent_stream_batches_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.agent_runs(id);

-- Name: agent_stream_batches agent_stream_batches_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_stream_batches
    ADD CONSTRAINT agent_stream_batches_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_stream_messages agent_stream_messages_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_stream_messages
    ADD CONSTRAINT agent_stream_messages_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_stream_segments agent_stream_segments_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_stream_segments
    ADD CONSTRAINT agent_stream_segments_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.agent_stream_batches(id);

-- Name: agent_stream_segments agent_stream_segments_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_stream_segments
    ADD CONSTRAINT agent_stream_segments_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.agent_stream_messages(id);

-- Name: agent_task_actions agent_task_actions_target_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_actions
    ADD CONSTRAINT agent_task_actions_target_task_id_fkey FOREIGN KEY (target_task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_task_actions agent_task_actions_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_actions
    ADD CONSTRAINT agent_task_actions_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_task_capabilities agent_task_capabilities_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_capabilities
    ADD CONSTRAINT agent_task_capabilities_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_task_context_snapshots agent_task_context_snapshots_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_context_snapshots
    ADD CONSTRAINT agent_task_context_snapshots_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_task_context_snapshots agent_task_context_snapshots_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_context_snapshots
    ADD CONSTRAINT agent_task_context_snapshots_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_task_deliveries agent_task_deliveries_task_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_deliveries
    ADD CONSTRAINT agent_task_deliveries_task_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_task_material_reads agent_task_material_reads_task_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_material_reads
    ADD CONSTRAINT agent_task_material_reads_task_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_task_materials agent_task_materials_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_materials
    ADD CONSTRAINT agent_task_materials_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES public.assets(id);

-- Name: agent_task_materials agent_task_materials_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_materials
    ADD CONSTRAINT agent_task_materials_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_task_mcp_business_access agent_task_mcp_business_acces_grant_id_owner_id_connection_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_mcp_business_access
    ADD CONSTRAINT agent_task_mcp_business_acces_grant_id_owner_id_connection_fkey FOREIGN KEY (grant_id, owner_id, connection_id) REFERENCES public.agent_mcp_business_grants(id, owner_id, connection_id);

-- Name: agent_task_mcp_business_access agent_task_mcp_business_access_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_mcp_business_access
    ADD CONSTRAINT agent_task_mcp_business_access_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_task_results agent_task_results_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_results
    ADD CONSTRAINT agent_task_results_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_task_sandbox agent_task_sandbox_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_sandbox
    ADD CONSTRAINT agent_task_sandbox_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_task_tool_services agent_task_tool_services_owner_id_provider_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_tool_services
    ADD CONSTRAINT agent_task_tool_services_owner_id_provider_version_id_fkey FOREIGN KEY (owner_id, provider, version_id) REFERENCES public.agent_tool_service_versions(owner_id, provider, id);

-- Name: agent_task_tool_services agent_task_tool_services_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_tool_services
    ADD CONSTRAINT agent_task_tool_services_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_tasks agent_tasks_conversation_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tasks
    ADD CONSTRAINT agent_tasks_conversation_id_owner_id_fkey FOREIGN KEY (conversation_id, owner_id) REFERENCES public.agent_conversations(id, owner_id);

-- Name: agent_tasks agent_tasks_parent_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tasks
    ADD CONSTRAINT agent_tasks_parent_task_id_fkey FOREIGN KEY (parent_task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_tasks agent_tasks_rework_of_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tasks
    ADD CONSTRAINT agent_tasks_rework_of_task_id_fkey FOREIGN KEY (rework_of_task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_tasks agent_tasks_trigger_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tasks
    ADD CONSTRAINT agent_tasks_trigger_message_id_fkey FOREIGN KEY (trigger_message_id) REFERENCES public.agent_conversation_messages(id);

-- Name: agent_tool_attempts agent_tool_attempts_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_attempts
    ADD CONSTRAINT agent_tool_attempts_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_tool_attempts agent_tool_attempts_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_attempts
    ADD CONSTRAINT agent_tool_attempts_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.agent_runs(id);

-- Name: agent_tool_attempts agent_tool_attempts_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_attempts
    ADD CONSTRAINT agent_tool_attempts_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_tool_service_operations agent_tool_service_operations_owner_id_provider_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_service_operations
    ADD CONSTRAINT agent_tool_service_operations_owner_id_provider_fkey FOREIGN KEY (owner_id, provider) REFERENCES public.agent_tool_service_settings(owner_id, provider);

-- Name: agent_tool_service_settings agent_tool_service_settings_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_service_settings
    ADD CONSTRAINT agent_tool_service_settings_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_tool_service_settings agent_tool_service_settings_owner_id_provider_current_vers_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_service_settings
    ADD CONSTRAINT agent_tool_service_settings_owner_id_provider_current_vers_fkey FOREIGN KEY (owner_id, provider, current_version_id) REFERENCES public.agent_tool_service_versions(owner_id, provider, id);

-- Name: agent_tool_service_versions agent_tool_service_versions_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_service_versions
    ADD CONSTRAINT agent_tool_service_versions_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_workspace_checkpoints agent_workspace_checkpoints_sandbox_run_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_checkpoints
    ADD CONSTRAINT agent_workspace_checkpoints_sandbox_run_id_owner_id_fkey FOREIGN KEY (sandbox_run_id, owner_id) REFERENCES public.agent_sandbox_runs(id, owner_id);

-- Name: agent_workspace_checkpoints agent_workspace_checkpoints_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_checkpoints
    ADD CONSTRAINT agent_workspace_checkpoints_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_workspace_checkpoints agent_workspace_checkpoints_temporary_object_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_checkpoints
    ADD CONSTRAINT agent_workspace_checkpoints_temporary_object_id_owner_id_fkey FOREIGN KEY (temporary_object_id, owner_id) REFERENCES public.asset_ephemeral_objects(id, owner_id);

-- Name: agent_workspace_output_versions agent_workspace_output_versions_asset_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_output_versions
    ADD CONSTRAINT agent_workspace_output_versions_asset_id_owner_id_fkey FOREIGN KEY (asset_id, owner_id) REFERENCES public.assets(id, owner_id);

-- Name: agent_workspace_output_versions agent_workspace_output_versions_output_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_output_versions
    ADD CONSTRAINT agent_workspace_output_versions_output_id_fkey FOREIGN KEY (output_id) REFERENCES public.agent_workspace_outputs(id) ON DELETE CASCADE;

-- Name: agent_workspace_outputs agent_workspace_outputs_asset_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_outputs
    ADD CONSTRAINT agent_workspace_outputs_asset_fkey FOREIGN KEY (asset_id, owner_id) REFERENCES public.assets(id, owner_id);

-- Name: agent_workspace_outputs agent_workspace_outputs_parent_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_outputs
    ADD CONSTRAINT agent_workspace_outputs_parent_fkey FOREIGN KEY (parent_output_id) REFERENCES public.agent_workspace_outputs(id);

-- Name: agent_workspace_outputs agent_workspace_outputs_task_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_outputs
    ADD CONSTRAINT agent_workspace_outputs_task_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: asset_direct_uploads asset_direct_uploads_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_direct_uploads
    ADD CONSTRAINT asset_direct_uploads_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: asset_ephemeral_expirations asset_ephemeral_expirations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_ephemeral_expirations
    ADD CONSTRAINT asset_ephemeral_expirations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: asset_ephemeral_expirations asset_ephemeral_expirations_temporary_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_ephemeral_expirations
    ADD CONSTRAINT asset_ephemeral_expirations_temporary_id_fkey FOREIGN KEY (temporary_id) REFERENCES public.asset_ephemeral_objects(id);

-- Name: asset_ephemeral_objects asset_ephemeral_objects_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_ephemeral_objects
    ADD CONSTRAINT asset_ephemeral_objects_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: asset_placements asset_placements_asset_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_placements
    ADD CONSTRAINT asset_placements_asset_id_owner_id_fkey FOREIGN KEY (asset_id, owner_id) REFERENCES public.assets(id, owner_id);

-- Name: asset_upload_requests asset_upload_requests_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.asset_upload_requests
    ADD CONSTRAINT asset_upload_requests_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: assets assets_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: capture_assets capture_assets_asset_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_assets
    ADD CONSTRAINT capture_assets_asset_fkey FOREIGN KEY (asset_id, owner_id) REFERENCES public.assets(id, owner_id);

-- Name: capture_assets capture_assets_capture_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_assets
    ADD CONSTRAINT capture_assets_capture_fkey FOREIGN KEY (capture_id, owner_id) REFERENCES public.captures(id, owner_id) ON DELETE CASCADE;

-- Name: capture_creation_receipts capture_creation_receipts_capture_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_creation_receipts
    ADD CONSTRAINT capture_creation_receipts_capture_fkey FOREIGN KEY (capture_id, owner_id) REFERENCES public.captures(id, owner_id) ON DELETE CASCADE;

-- Name: capture_creation_receipts capture_creation_receipts_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_creation_receipts
    ADD CONSTRAINT capture_creation_receipts_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: capture_enrichments capture_enrichments_capture_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_enrichments
    ADD CONSTRAINT capture_enrichments_capture_fkey FOREIGN KEY (capture_id, owner_id) REFERENCES public.captures(id, owner_id) ON DELETE CASCADE;

-- Name: capture_entries capture_entries_capture_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_entries
    ADD CONSTRAINT capture_entries_capture_fkey FOREIGN KEY (capture_id, owner_id) REFERENCES public.captures(id, owner_id) ON DELETE CASCADE;

-- Name: capture_snapshots capture_snapshots_capture_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_snapshots
    ADD CONSTRAINT capture_snapshots_capture_fkey FOREIGN KEY (capture_id, owner_id) REFERENCES public.captures(id, owner_id) ON DELETE CASCADE;

-- Name: capture_snapshots capture_snapshots_cover_asset_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_snapshots
    ADD CONSTRAINT capture_snapshots_cover_asset_fkey FOREIGN KEY (cover_asset_id, owner_id) REFERENCES public.assets(id, owner_id);

-- Name: capture_tag_links capture_tag_links_capture_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_tag_links
    ADD CONSTRAINT capture_tag_links_capture_fkey FOREIGN KEY (capture_id, owner_id) REFERENCES public.captures(id, owner_id) ON DELETE CASCADE;

-- Name: capture_tag_links capture_tag_links_tag_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_tag_links
    ADD CONSTRAINT capture_tag_links_tag_fkey FOREIGN KEY (tag_id, owner_id) REFERENCES public.capture_tags(id, owner_id) ON DELETE CASCADE;

-- Name: capture_tags capture_tags_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.capture_tags
    ADD CONSTRAINT capture_tags_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: captures captures_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.captures
    ADD CONSTRAINT captures_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: exchange_import_operations exchange_import_operations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.exchange_import_operations
    ADD CONSTRAINT exchange_import_operations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: identity_device_authorizations identity_device_authorizations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.identity_device_authorizations
    ADD CONSTRAINT identity_device_authorizations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: identity_device_sessions identity_device_sessions_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.identity_device_sessions
    ADD CONSTRAINT identity_device_sessions_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: knowledge_content_edits knowledge_content_edits_document_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_content_edits
    ADD CONSTRAINT knowledge_content_edits_document_id_owner_id_fkey FOREIGN KEY (document_id, owner_id) REFERENCES public.knowledge_documents(id, owner_id);

-- Name: knowledge_document_attachments knowledge_document_attachments_asset_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_attachments
    ADD CONSTRAINT knowledge_document_attachments_asset_id_owner_id_fkey FOREIGN KEY (asset_id, owner_id) REFERENCES public.assets(id, owner_id);

-- Name: knowledge_document_attachments knowledge_document_attachments_document_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_attachments
    ADD CONSTRAINT knowledge_document_attachments_document_id_owner_id_fkey FOREIGN KEY (document_id, owner_id) REFERENCES public.knowledge_documents(id, owner_id);

-- Name: knowledge_document_blocks knowledge_document_blocks_document_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_blocks
    ADD CONSTRAINT knowledge_document_blocks_document_id_owner_id_fkey FOREIGN KEY (document_id, owner_id) REFERENCES public.knowledge_documents(id, owner_id);

-- Name: knowledge_document_checkpoints knowledge_document_checkpoint_document_id_revision_owner_i_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_checkpoints
    ADD CONSTRAINT knowledge_document_checkpoint_document_id_revision_owner_i_fkey FOREIGN KEY (document_id, revision, owner_id) REFERENCES public.knowledge_document_versions(document_id, revision, owner_id);

-- Name: knowledge_document_content_assets knowledge_document_content_assets_asset_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_content_assets
    ADD CONSTRAINT knowledge_document_content_assets_asset_id_owner_id_fkey FOREIGN KEY (asset_id, owner_id) REFERENCES public.assets(id, owner_id);

-- Name: knowledge_document_content_assets knowledge_document_content_assets_document_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_content_assets
    ADD CONSTRAINT knowledge_document_content_assets_document_id_owner_id_fkey FOREIGN KEY (document_id, owner_id) REFERENCES public.knowledge_documents(id, owner_id);

-- Name: knowledge_document_creations knowledge_document_creations_document_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_creations
    ADD CONSTRAINT knowledge_document_creations_document_id_owner_id_fkey FOREIGN KEY (document_id, owner_id) REFERENCES public.knowledge_documents(id, owner_id);

-- Name: knowledge_document_links knowledge_document_links_source_document_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_links
    ADD CONSTRAINT knowledge_document_links_source_document_id_owner_id_fkey FOREIGN KEY (source_document_id, owner_id) REFERENCES public.knowledge_documents(id, owner_id);

-- Name: knowledge_document_navigation knowledge_document_navigation_document_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_navigation
    ADD CONSTRAINT knowledge_document_navigation_document_id_owner_id_fkey FOREIGN KEY (document_id, owner_id) REFERENCES public.knowledge_documents(id, owner_id);

-- Name: knowledge_document_navigation knowledge_document_navigation_parent_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_navigation
    ADD CONSTRAINT knowledge_document_navigation_parent_id_owner_id_fkey FOREIGN KEY (parent_id, owner_id) REFERENCES public.knowledge_documents(id, owner_id);

-- Name: knowledge_document_navigation_state knowledge_document_navigation_state_document_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_navigation_state
    ADD CONSTRAINT knowledge_document_navigation_state_document_id_owner_id_fkey FOREIGN KEY (document_id, owner_id) REFERENCES public.knowledge_documents(id, owner_id);

-- Name: knowledge_document_navigation_state knowledge_document_navigation_state_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_navigation_state
    ADD CONSTRAINT knowledge_document_navigation_state_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: knowledge_document_tags knowledge_document_tags_document_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_tags
    ADD CONSTRAINT knowledge_document_tags_document_id_owner_id_fkey FOREIGN KEY (document_id, owner_id) REFERENCES public.knowledge_documents(id, owner_id);

-- Name: knowledge_document_tags knowledge_document_tags_tag_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_tags
    ADD CONSTRAINT knowledge_document_tags_tag_id_owner_id_fkey FOREIGN KEY (tag_id, owner_id) REFERENCES public.knowledge_tags(id, owner_id) ON DELETE CASCADE;

-- Name: knowledge_document_version_assets knowledge_document_version_as_document_id_revision_owner_i_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_version_assets
    ADD CONSTRAINT knowledge_document_version_as_document_id_revision_owner_i_fkey FOREIGN KEY (document_id, revision, owner_id) REFERENCES public.knowledge_document_versions(document_id, revision, owner_id);

-- Name: knowledge_document_version_assets knowledge_document_version_assets_asset_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_version_assets
    ADD CONSTRAINT knowledge_document_version_assets_asset_id_owner_id_fkey FOREIGN KEY (asset_id, owner_id) REFERENCES public.assets(id, owner_id);

-- Name: knowledge_document_versions knowledge_document_versions_document_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_document_versions
    ADD CONSTRAINT knowledge_document_versions_document_id_owner_id_fkey FOREIGN KEY (document_id, owner_id) REFERENCES public.knowledge_documents(id, owner_id);

-- Name: knowledge_documents knowledge_documents_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_documents
    ADD CONSTRAINT knowledge_documents_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: knowledge_tags knowledge_tags_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.knowledge_tags
    ADD CONSTRAINT knowledge_tags_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_configuration_versions model_provider_version_fk; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_configuration_versions
    ADD CONSTRAINT model_provider_version_fk FOREIGN KEY (provider_version_id, owner_id) REFERENCES public.agent_model_provider_versions(id, owner_id);

-- Name: publishing_operations publishing_operations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_operations
    ADD CONSTRAINT publishing_operations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: publishing_posts publishing_posts_current_version_fk; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_posts
    ADD CONSTRAINT publishing_posts_current_version_fk FOREIGN KEY (current_version_id, id, owner_id) REFERENCES public.publishing_versions(id, post_id, owner_id);

-- Name: publishing_posts publishing_posts_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_posts
    ADD CONSTRAINT publishing_posts_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: publishing_posts publishing_posts_site_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_posts
    ADD CONSTRAINT publishing_posts_site_id_owner_id_fkey FOREIGN KEY (site_id, owner_id) REFERENCES public.publishing_sites(id, owner_id);

-- Name: publishing_preview_assets publishing_preview_assets_asset_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_preview_assets
    ADD CONSTRAINT publishing_preview_assets_asset_id_owner_id_fkey FOREIGN KEY (asset_id, owner_id) REFERENCES public.assets(id, owner_id);

-- Name: publishing_preview_assets publishing_preview_assets_preview_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_preview_assets
    ADD CONSTRAINT publishing_preview_assets_preview_id_owner_id_fkey FOREIGN KEY (preview_id, owner_id) REFERENCES public.publishing_previews(id, owner_id);

-- Name: publishing_previews publishing_previews_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_previews
    ADD CONSTRAINT publishing_previews_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: publishing_previews publishing_previews_post_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_previews
    ADD CONSTRAINT publishing_previews_post_id_owner_id_fkey FOREIGN KEY (post_id, owner_id) REFERENCES public.publishing_posts(id, owner_id);

-- Name: publishing_previews publishing_previews_site_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_previews
    ADD CONSTRAINT publishing_previews_site_id_owner_id_fkey FOREIGN KEY (site_id, owner_id) REFERENCES public.publishing_sites(id, owner_id);

-- Name: publishing_sites publishing_sites_current_version_fk; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_sites
    ADD CONSTRAINT publishing_sites_current_version_fk FOREIGN KEY (current_version_id, id, owner_id) REFERENCES public.publishing_versions(id, site_id, owner_id);

-- Name: publishing_sites publishing_sites_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_sites
    ADD CONSTRAINT publishing_sites_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: publishing_version_assets publishing_version_assets_asset_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_version_assets
    ADD CONSTRAINT publishing_version_assets_asset_id_owner_id_fkey FOREIGN KEY (asset_id, owner_id) REFERENCES public.assets(id, owner_id);

-- Name: publishing_version_assets publishing_version_assets_version_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_version_assets
    ADD CONSTRAINT publishing_version_assets_version_id_owner_id_fkey FOREIGN KEY (version_id, owner_id) REFERENCES public.publishing_versions(id, owner_id);

-- Name: publishing_versions publishing_versions_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_versions
    ADD CONSTRAINT publishing_versions_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: publishing_versions publishing_versions_post_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_versions
    ADD CONSTRAINT publishing_versions_post_id_owner_id_fkey FOREIGN KEY (post_id, owner_id) REFERENCES public.publishing_posts(id, owner_id);

-- Name: publishing_versions publishing_versions_site_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.publishing_versions
    ADD CONSTRAINT publishing_versions_site_id_owner_id_fkey FOREIGN KEY (site_id, owner_id) REFERENCES public.publishing_sites(id, owner_id);

-- Name: settings_preferences settings_preferences_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.settings_preferences
    ADD CONSTRAINT settings_preferences_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_memory_review_backfill; Type: SEED; Schema: public; Owner: -

INSERT INTO public.agent_memory_review_backfill DEFAULT VALUES;
