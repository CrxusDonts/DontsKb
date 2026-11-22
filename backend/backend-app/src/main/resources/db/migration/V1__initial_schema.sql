-- DontsBackend initial schema, PostgreSQL 17.
-- Consolidated on 2026-11-22 from the verified final schema of V1–V13 (after dropping legacy unused tables and columns).
-- Fresh empty databases only; Flyway owns its history table. Future changes start at V2.
-- No account, credential or business data is bundled in this baseline.

-- Name: pg_trgm; Type: EXTENSION; Schema: -; Owner: -

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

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
    CONSTRAINT agent_conversations_sequence_check CHECK ((sequence >= 0))
);

-- Name: agent_correction_observations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_correction_observations (
    task_id character varying(64) NOT NULL,
    owner_id character varying(64) NOT NULL,
    goal_revision bigint NOT NULL,
    object_kind character varying(20) NOT NULL,
    object_id character varying(200) NOT NULL,
    attempt_key character varying(200) NOT NULL,
    source_hash character varying(64) NOT NULL,
    diagnostics_hash character varying(64) NOT NULL,
    consecutive integer NOT NULL,
    CONSTRAINT agent_correction_observations_consecutive_check CHECK (((consecutive >= 1) AND (consecutive <= 3)))
);

-- Name: agent_correction_progress; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_correction_progress (
    task_id character varying(64) NOT NULL,
    owner_id character varying(64) NOT NULL,
    goal_revision bigint NOT NULL,
    object_kind character varying(20) NOT NULL,
    object_id character varying(200) NOT NULL,
    source_hash character varying(64) NOT NULL,
    diagnostics_hash character varying(64) NOT NULL,
    consecutive integer NOT NULL,
    CONSTRAINT agent_correction_progress_consecutive_check CHECK (((consecutive >= 1) AND (consecutive <= 3)))
);

-- Name: agent_document_artifact_bindings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_document_artifact_bindings (
    proposal_id character varying(36) NOT NULL,
    artifact_id character varying(36) NOT NULL,
    version integer NOT NULL,
    owner_id character varying(36) NOT NULL
);

-- Name: agent_document_artifact_usage; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_document_artifact_usage (
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    bytes bigint NOT NULL,
    attempts integer NOT NULL,
    repairs integer NOT NULL,
    CONSTRAINT agent_document_artifact_usage_attempts_check CHECK ((attempts >= 1)),
    CONSTRAINT agent_document_artifact_usage_bytes_check CHECK (((bytes >= 0) AND (bytes <= 52428800))),
    CONSTRAINT agent_document_artifact_usage_repairs_check CHECK ((repairs >= 0))
);

-- Name: agent_document_artifacts; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_document_artifacts (
    id character varying(36) NOT NULL,
    version integer NOT NULL,
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    call_id character varying(200) NOT NULL,
    input_hash character varying(64) NOT NULL,
    run_id character varying(36) NOT NULL,
    fencing bigint NOT NULL,
    state character varying(20) NOT NULL,
    snapshot jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_document_artifacts_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_document_artifacts_snapshot_check CHECK ((jsonb_typeof(snapshot) = 'object'::text)),
    CONSTRAINT agent_document_artifacts_state_check CHECK (((state)::text = ANY (ARRAY[('PREPARING'::character varying)::text, ('INVALID'::character varying)::text, ('READY'::character varying)::text, ('BOUND'::character varying)::text, ('STOPPED'::character varying)::text, ('UNAVAILABLE'::character varying)::text, ('ABANDONED'::character varying)::text]))),
    CONSTRAINT agent_document_artifacts_version_check CHECK ((version > 0))
);

-- Name: agent_document_candidate_calls; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_document_candidate_calls (
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    call_id character varying(200) NOT NULL,
    input_hash character varying(64) NOT NULL,
    result text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_document_candidate_calls_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_document_candidate_calls_result_check CHECK ((octet_length(result) <= 65536))
);

-- Name: agent_document_candidate_decisions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_document_candidate_decisions (
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    call_id character varying(200) NOT NULL,
    input_hash character varying(64) NOT NULL,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_document_candidate_decisions_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_document_candidate_decisions_reason_check CHECK ((octet_length(reason) <= 8192))
);

-- Name: agent_document_candidate_versions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_document_candidate_versions (
    candidate_id character varying(36) NOT NULL,
    version integer NOT NULL,
    snapshot jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_document_candidate_versions_snapshot_check CHECK ((jsonb_typeof(snapshot) = 'object'::text)),
    CONSTRAINT agent_document_candidate_versions_version_check CHECK ((version > 0))
);

-- Name: agent_document_candidates; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_document_candidates (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    target_key character varying(80) NOT NULL,
    version integer NOT NULL,
    state character varying(20) NOT NULL,
    snapshot jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_document_candidates_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_document_candidates_snapshot_check CHECK ((jsonb_typeof(snapshot) = 'object'::text)),
    CONSTRAINT agent_document_candidates_state_check CHECK (((state)::text = ANY (ARRAY[('INVALID'::character varying)::text, ('READY'::character varying)::text, ('STOPPED'::character varying)::text, ('SUBMITTED'::character varying)::text, ('ABANDONED'::character varying)::text]))),
    CONSTRAINT agent_document_candidates_version_check CHECK ((version > 0))
);

-- Name: agent_document_repair_usage; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_document_repair_usage (
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    repairs integer NOT NULL,
    CONSTRAINT agent_document_repair_usage_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_document_repair_usage_repairs_check CHECK ((repairs >= 0))
);

-- Name: agent_events; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_events (
    event_id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    sequence bigint NOT NULL,
    kind character varying(24) NOT NULL,
    payload jsonb NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone,
    CONSTRAINT agent_events_kind_check CHECK (((kind)::text = ANY (ARRAY[('task'::character varying)::text, ('message_delta'::character varying)::text, ('message_closed'::character varying)::text, ('thinking_delta'::character varying)::text, ('result'::character varying)::text, ('error'::character varying)::text, ('activity'::character varying)::text, ('approval'::character varying)::text, ('sandbox_state'::character varying)::text, ('workspace_checkpointed'::character varying)::text, ('workspace_output'::character varying)::text, ('sandbox_command'::character varying)::text]))),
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
    CONSTRAINT agent_execution_items_kind_check CHECK (((kind)::text = ANY (ARRAY[('tool'::character varying)::text, ('message'::character varying)::text]))),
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
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: agent_mcp_grants; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_mcp_grants (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    connection_id character varying(36) NOT NULL,
    tool_name character varying(200) NOT NULL,
    session_digest character varying(64) NOT NULL,
    resource_scope character varying(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT agent_mcp_grants_check CHECK (((expires_at > created_at) AND (expires_at <= (created_at + '01:00:00'::interval)))),
    CONSTRAINT agent_mcp_grants_resource_scope_check CHECK (((resource_scope)::text = ANY (ARRAY[('read-only-connection'::character varying)::text, ('proposal-only-connection'::character varying)::text])))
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
    CONSTRAINT agent_memories_content_check CHECK ((char_length(content) <= 1024)),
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

-- Name: agent_memory_settings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_memory_settings (
    owner_id character varying(36) NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    revision bigint DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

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
    base_url text NOT NULL,
    model_name character varying(200) NOT NULL,
    enabled boolean NOT NULL,
    credential text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    reasoning_summary boolean DEFAULT false NOT NULL,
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
    CONSTRAINT agent_model_profiles_revision_check CHECK ((revision > 0))
);

-- Name: agent_model_references; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_references (
    ref character varying(36) NOT NULL,
    kind character varying(32) NOT NULL,
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    object_id character varying(36) NOT NULL,
    version integer NOT NULL,
    digest character varying(128) NOT NULL,
    CONSTRAINT agent_model_references_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_model_references_version_check CHECK ((version > 0))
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

-- Name: agent_model_settings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_settings (
    owner_id character varying(36) NOT NULL,
    revision bigint NOT NULL,
    CONSTRAINT agent_model_settings_revision_check CHECK ((revision >= 0))
);

-- Name: agent_model_tool_calls; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_model_tool_calls (
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    call_id character varying(200) NOT NULL,
    tool_name character varying(100) NOT NULL,
    input_hash character varying(64) NOT NULL,
    CONSTRAINT agent_model_tool_calls_goal_revision_check CHECK ((goal_revision > 0))
);

-- Name: agent_operations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_operations (
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    proposal_id character varying(36) NOT NULL,
    action character varying(16) NOT NULL,
    digest character varying(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_operations_action_check CHECK (((action)::text = ANY (ARRAY[('confirm'::character varying)::text, ('reject'::character varying)::text, ('reconcile'::character varying)::text])))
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
    CONSTRAINT agent_proposals_check CHECK (((body IS NULL) <> (asset_id IS NULL))),
    CONSTRAINT agent_proposals_check1 CHECK ((((status)::text = 'applied'::text) = (receipt IS NOT NULL))),
    CONSTRAINT agent_proposals_kind_check CHECK (((kind)::text = ANY (ARRAY[('document_edit'::character varying)::text, ('document_create'::character varying)::text, ('capture_note'::character varying)::text, ('mcp_action'::character varying)::text]))),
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
    files_json jsonb DEFAULT '[]'::jsonb NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    source_kind character varying(24) NOT NULL,
    source_ref character varying(512),
    revision bigint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_skills_description_nonblank CHECK ((char_length(btrim((description)::text)) > 0)),
    CONSTRAINT agent_skills_files_json_array CHECK ((jsonb_typeof(files_json) = 'array'::text)),
    CONSTRAINT agent_skills_files_json_size CHECK ((octet_length((files_json)::text) <= 16777216)),
    CONSTRAINT agent_skills_name_format CHECK (((name)::text ~ '^[a-z0-9][a-z0-9_-]{0,63}$'::text)),
    CONSTRAINT agent_skills_revision_positive CHECK ((revision > 0)),
    CONSTRAINT agent_skills_skill_md_size CHECK ((octet_length(skill_md) <= 524288)),
    CONSTRAINT agent_skills_source_kind_valid CHECK (((source_kind)::text = ANY ((ARRAY['manual'::character varying, 'upload_md'::character varying, 'upload_zip'::character varying, 'url'::character varying])::text[])))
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

-- Name: agent_task_actions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_task_actions (
    task_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    kind character varying(16) NOT NULL,
    base_revision bigint NOT NULL,
    instruction text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_task_actions_kind_check CHECK (((kind)::text = ANY (ARRAY[('steer'::character varying)::text, ('resume'::character varying)::text, ('edit'::character varying)::text])))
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

-- Name: agent_task_mcp_tools; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_task_mcp_tools (
    task_id character varying(36) NOT NULL,
    connection_id character varying(36) NOT NULL,
    tool_name character varying(200) NOT NULL,
    catalog_hash character varying(64) NOT NULL,
    grant_id character varying(36) NOT NULL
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
    partial_text text DEFAULT ''::text NOT NULL,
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
    execution_outcome jsonb,
    workflow_input jsonb,
    workflow_checkpoint jsonb,
    CONSTRAINT agent_tasks_budget_epoch_check CHECK ((budget_epoch > 0)),
    CONSTRAINT agent_tasks_current_message_offset_check CHECK ((current_message_offset >= 0)),
    CONSTRAINT agent_tasks_execution_outcome_check CHECK (((execution_outcome IS NULL) OR (jsonb_typeof(execution_outcome) = 'object'::text))),
    CONSTRAINT agent_tasks_expected_selection_revision_check CHECK (((expected_selection_revision IS NULL) OR (expected_selection_revision >= 0))),
    CONSTRAINT agent_tasks_goal_check CHECK (((char_length(goal) >= 1) AND (char_length(goal) <= 18000))),
    CONSTRAINT agent_tasks_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_tasks_kind_check CHECK (((kind)::text = 'agent'::text)),
    CONSTRAINT agent_tasks_partial_text_check CHECK ((octet_length(partial_text) <= 65536)),
    CONSTRAINT agent_tasks_plan_check CHECK ((octet_length(plan) <= 32768)),
    CONSTRAINT agent_tasks_status_check CHECK (((status)::text = ANY (ARRAY[('queued'::character varying)::text, ('running'::character varying)::text, ('stopping'::character varying)::text, ('waiting_confirmation'::character varying)::text, ('completed'::character varying)::text, ('blocked'::character varying)::text, ('cancelled'::character varying)::text]))),
    CONSTRAINT agent_tasks_thinking_bytes_check CHECK (((thinking_bytes >= 0) AND (thinking_bytes <= 65537)))
);

-- Name: agent_tavily_research; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_tavily_research (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    input_hash character varying(64) NOT NULL,
    credential_version character varying(64) NOT NULL,
    state character varying(16) NOT NULL,
    request_id character varying(36),
    reason character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_tavily_research_check CHECK ((((state)::text <> ALL (ARRAY[('SUBMITTED'::character varying)::text, ('COMPLETED'::character varying)::text])) OR (request_id IS NOT NULL))),
    CONSTRAINT agent_tavily_research_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_tavily_research_state_check CHECK (((state)::text = ANY (ARRAY[('PREPARED'::character varying)::text, ('SUBMITTED'::character varying)::text, ('COMPLETED'::character varying)::text, ('FAILED'::character varying)::text, ('UNKNOWN'::character varying)::text])))
);

-- Name: agent_tool_asks; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.agent_tool_asks (
    task_id character varying(64) NOT NULL,
    owner_id character varying(64) NOT NULL,
    goal_revision bigint NOT NULL,
    call_id character varying(200) NOT NULL,
    tool_name character varying(200) NOT NULL,
    input_hash character varying(64) NOT NULL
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
    CONSTRAINT agent_workspace_outputs_goal_revision_check CHECK ((goal_revision > 0)),
    CONSTRAINT agent_workspace_outputs_role_check CHECK (((role)::text = ANY (ARRAY[('output'::character varying)::text, ('source'::character varying)::text]))),
    CONSTRAINT agent_workspace_outputs_size_check CHECK (((size >= 0) AND (size <= 6291456))),
    CONSTRAINT agent_workspace_outputs_source_kind_check CHECK (((source_kind)::text = ANY (ARRAY[('auto_scan'::character varying)::text, ('explicit'::character varying)::text])))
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
    CONSTRAINT capture_enrichments_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT capture_enrichments_image_caption_check CHECK (((image_caption IS NULL) OR (char_length(image_caption) <= 2000))),
    CONSTRAINT capture_enrichments_lease_check CHECK (((lease_owner IS NULL) = (lease_expires_at IS NULL))),
    CONSTRAINT capture_enrichments_status_check CHECK (((status)::text = ANY (ARRAY['pending'::text, 'ready'::text, 'skipped'::text, 'failed'::text]))),
    CONSTRAINT capture_enrichments_summary_check CHECK (((summary IS NULL) OR (char_length(summary) <= 2000)))
);

-- Name: TABLE capture_enrichments; Type: COMMENT; Schema: public; Owner: -

COMMENT ON TABLE public.capture_enrichments IS '收集卡片异步 AI 摘要与多模态图片理解结果';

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

-- Name: configured_models; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.configured_models (
    id character varying(64) NOT NULL,
    connection_id character varying(64) NOT NULL,
    model_name character varying(200) NOT NULL,
    config_version character varying(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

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

-- Name: model_connections; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.model_connections (
    id character varying(64) NOT NULL,
    provider character varying(32) NOT NULL,
    endpoint text NOT NULL,
    credential_ref character varying(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT model_connections_credential_ref_check CHECK ((((credential_ref)::text = 'server-primary'::text) OR ((credential_ref)::text ~ '^user-model:[0-9a-f-]{36}$'::text))),
    CONSTRAINT model_connections_provider_check CHECK (((provider)::text = 'openai-compatible'::text))
);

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

-- Name: agent_capture_grants agent_capture_grants_owner_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_capture_grants
    ADD CONSTRAINT agent_capture_grants_owner_id_id_key UNIQUE (owner_id, id);

-- Name: agent_capture_grants agent_capture_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_capture_grants
    ADD CONSTRAINT agent_capture_grants_pkey PRIMARY KEY (id);

-- Name: agent_conversation_document_reads agent_conversation_document_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_document_reads
    ADD CONSTRAINT agent_conversation_document_reads_pkey PRIMARY KEY (owner_id, task_id, goal_revision, document_id);

-- Name: agent_conversation_model_operations agent_conversation_model_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_model_operations
    ADD CONSTRAINT agent_conversation_model_operations_pkey PRIMARY KEY (conversation_id, operation_id);

-- Name: agent_conversation_model_selections agent_conversation_model_selections_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_model_selections
    ADD CONSTRAINT agent_conversation_model_selections_pkey PRIMARY KEY (conversation_id);

-- Name: agent_conversations agent_conversations_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversations
    ADD CONSTRAINT agent_conversations_id_owner_id_key UNIQUE (id, owner_id);

-- Name: agent_conversations agent_conversations_owner_id_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversations
    ADD CONSTRAINT agent_conversations_owner_id_operation_id_key UNIQUE (owner_id, operation_id);

-- Name: agent_conversations agent_conversations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversations
    ADD CONSTRAINT agent_conversations_pkey PRIMARY KEY (id);

-- Name: agent_correction_observations agent_correction_observations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_correction_observations
    ADD CONSTRAINT agent_correction_observations_pkey PRIMARY KEY (task_id, goal_revision, object_kind, object_id, attempt_key);

-- Name: agent_correction_progress agent_correction_progress_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_correction_progress
    ADD CONSTRAINT agent_correction_progress_pkey PRIMARY KEY (task_id, goal_revision, object_kind, object_id);

-- Name: agent_document_artifact_bindings agent_document_artifact_bindings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_artifact_bindings
    ADD CONSTRAINT agent_document_artifact_bindings_pkey PRIMARY KEY (proposal_id, artifact_id);

-- Name: agent_document_artifact_usage agent_document_artifact_usage_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_artifact_usage
    ADD CONSTRAINT agent_document_artifact_usage_pkey PRIMARY KEY (task_id);

-- Name: agent_document_artifacts agent_document_artifacts_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_artifacts
    ADD CONSTRAINT agent_document_artifacts_pkey PRIMARY KEY (id, version);

-- Name: agent_document_artifacts agent_document_artifacts_task_id_goal_revision_call_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_artifacts
    ADD CONSTRAINT agent_document_artifacts_task_id_goal_revision_call_id_key UNIQUE (task_id, goal_revision, call_id);

-- Name: agent_document_candidate_calls agent_document_candidate_calls_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_candidate_calls
    ADD CONSTRAINT agent_document_candidate_calls_pkey PRIMARY KEY (task_id, goal_revision, call_id);

-- Name: agent_document_candidate_decisions agent_document_candidate_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_candidate_decisions
    ADD CONSTRAINT agent_document_candidate_decisions_pkey PRIMARY KEY (task_id, goal_revision, call_id);

-- Name: agent_document_candidate_versions agent_document_candidate_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_candidate_versions
    ADD CONSTRAINT agent_document_candidate_versions_pkey PRIMARY KEY (candidate_id, version);

-- Name: agent_document_candidates agent_document_candidates_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_candidates
    ADD CONSTRAINT agent_document_candidates_pkey PRIMARY KEY (id);

-- Name: agent_document_repair_usage agent_document_repair_usage_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_repair_usage
    ADD CONSTRAINT agent_document_repair_usage_pkey PRIMARY KEY (task_id, goal_revision);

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

-- Name: agent_mcp_grants agent_mcp_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_grants
    ADD CONSTRAINT agent_mcp_grants_pkey PRIMARY KEY (id);

-- Name: agent_memories agent_memories_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_id_owner_id_key UNIQUE (id, owner_id);

-- Name: agent_memories agent_memories_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_pkey PRIMARY KEY (id);

-- Name: agent_memory_operations agent_memory_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memory_operations
    ADD CONSTRAINT agent_memory_operations_pkey PRIMARY KEY (owner_id, operation_id);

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

-- Name: agent_model_references agent_model_references_owner_id_task_id_goal_revision_kind__key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_references
    ADD CONSTRAINT agent_model_references_owner_id_task_id_goal_revision_kind__key UNIQUE (owner_id, task_id, goal_revision, kind, object_id, version);

-- Name: agent_model_references agent_model_references_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_references
    ADD CONSTRAINT agent_model_references_pkey PRIMARY KEY (ref);

-- Name: agent_model_request_bindings agent_model_request_bindings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_request_bindings
    ADD CONSTRAINT agent_model_request_bindings_pkey PRIMARY KEY (request_id);

-- Name: agent_model_reservations agent_model_reservations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_reservations
    ADD CONSTRAINT agent_model_reservations_pkey PRIMARY KEY (operation_id);

-- Name: agent_model_settings agent_model_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_settings
    ADD CONSTRAINT agent_model_settings_pkey PRIMARY KEY (owner_id);

-- Name: agent_model_tool_calls agent_model_tool_calls_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_tool_calls
    ADD CONSTRAINT agent_model_tool_calls_pkey PRIMARY KEY (task_id, goal_revision, call_id);

-- Name: agent_operations agent_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_operations
    ADD CONSTRAINT agent_operations_pkey PRIMARY KEY (owner_id, operation_id);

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

-- Name: agent_task_materials agent_task_materials_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_materials
    ADD CONSTRAINT agent_task_materials_pkey PRIMARY KEY (id);

-- Name: agent_task_materials agent_task_materials_task_id_document_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_materials
    ADD CONSTRAINT agent_task_materials_task_id_document_id_key UNIQUE (task_id, document_id);

-- Name: agent_task_mcp_tools agent_task_mcp_tools_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_mcp_tools
    ADD CONSTRAINT agent_task_mcp_tools_pkey PRIMARY KEY (task_id, connection_id, tool_name);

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

-- Name: agent_tavily_research agent_tavily_research_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tavily_research
    ADD CONSTRAINT agent_tavily_research_pkey PRIMARY KEY (id);

-- Name: agent_tavily_research agent_tavily_research_request_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tavily_research
    ADD CONSTRAINT agent_tavily_research_request_id_key UNIQUE (request_id);

-- Name: agent_tavily_research agent_tavily_research_task_id_goal_revision_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tavily_research
    ADD CONSTRAINT agent_tavily_research_task_id_goal_revision_key UNIQUE (task_id, goal_revision);

-- Name: agent_tool_asks agent_tool_asks_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_asks
    ADD CONSTRAINT agent_tool_asks_pkey PRIMARY KEY (task_id, goal_revision, call_id);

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

-- Name: configured_models configured_models_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.configured_models
    ADD CONSTRAINT configured_models_pkey PRIMARY KEY (id);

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

-- Name: model_connections model_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.model_connections
    ADD CONSTRAINT model_connections_pkey PRIMARY KEY (id);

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

-- Name: agent_conversations_owner_updated; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_conversations_owner_updated ON public.agent_conversations USING btree (owner_id, updated_at DESC, id);

-- Name: agent_document_active_candidate; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX agent_document_active_candidate ON public.agent_document_candidates USING btree (task_id, goal_revision, target_key) WHERE ((state)::text <> ALL (ARRAY[('SUBMITTED'::character varying)::text, ('ABANDONED'::character varying)::text]));

-- Name: agent_document_artifacts_owner; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_document_artifacts_owner ON public.agent_document_artifacts USING btree (owner_id, task_id, goal_revision);

-- Name: agent_document_candidate_owner; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_document_candidate_owner ON public.agent_document_candidates USING btree (owner_id, task_id, goal_revision);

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

-- Name: agent_memories_active; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_memories_active ON public.agent_memories USING btree (owner_id, updated_at) WHERE (revoked_at IS NULL);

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

-- Name: agent_scope_session_state_session_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_scope_session_state_session_idx ON public.agent_scope_session_state USING btree (session_id);

-- Name: agent_skills_owner_updated_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_skills_owner_updated_idx ON public.agent_skills USING btree (owner_id, updated_at DESC);

-- Name: agent_stream_messages_open_goal_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_stream_messages_open_goal_idx ON public.agent_stream_messages USING btree (task_id, goal_revision, ordinal DESC) WHERE (closed_sequence IS NULL);

-- Name: agent_stream_messages_owner_task; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_stream_messages_owner_task ON public.agent_stream_messages USING btree (owner_id, task_id, ordinal);

-- Name: agent_tasks_conversation_created_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_tasks_conversation_created_idx ON public.agent_tasks USING btree (conversation_id, created_at, id);

-- Name: agent_tasks_queue; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_tasks_queue ON public.agent_tasks USING btree (conversation_id, created_at, id) WHERE ((status)::text = ANY (ARRAY[('queued'::character varying)::text, ('running'::character varying)::text, ('stopping'::character varying)::text]));

-- Name: agent_tavily_research_owner_task; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_tavily_research_owner_task ON public.agent_tavily_research USING btree (owner_id, task_id);

-- Name: agent_tool_attempts_task_run_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_tool_attempts_task_run_idx ON public.agent_tool_attempts USING btree (task_id, run_id);

-- Name: agent_workspace_checkpoints_saved_lookup_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX agent_workspace_checkpoints_saved_lookup_idx ON public.agent_workspace_checkpoints USING btree (task_id, owner_id, goal_revision, created_at DESC, id DESC) WHERE ((state)::text = 'saved'::text);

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

-- Name: publishing_public_posts; Type: INDEX; Schema: public; Owner: -

CREATE INDEX publishing_public_posts ON public.publishing_posts USING btree (site_id, published_at, id) WHERE (current_version_id IS NOT NULL);

-- Name: publishing_site_versions; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX publishing_site_versions ON public.publishing_versions USING btree (site_id, version) WHERE (post_id IS NULL);

-- Name: agent_tasks agent_clear_in_flight_model_request_trigger; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER agent_clear_in_flight_model_request_trigger BEFORE UPDATE OF status ON public.agent_tasks FOR EACH ROW EXECUTE FUNCTION public.agent_clear_in_flight_model_request();

-- Name: agent_capture_grants agent_capture_grants_conversation_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_capture_grants
    ADD CONSTRAINT agent_capture_grants_conversation_id_owner_id_fkey FOREIGN KEY (conversation_id, owner_id) REFERENCES public.agent_conversations(id, owner_id);

-- Name: agent_conversation_document_reads agent_conversation_document_reads_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_document_reads
    ADD CONSTRAINT agent_conversation_document_reads_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.agent_conversations(id);

-- Name: agent_conversation_document_reads agent_conversation_document_reads_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_document_reads
    ADD CONSTRAINT agent_conversation_document_reads_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_conversation_document_reads agent_conversation_document_reads_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversation_document_reads
    ADD CONSTRAINT agent_conversation_document_reads_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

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

-- Name: agent_conversations agent_conversations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_conversations
    ADD CONSTRAINT agent_conversations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_correction_observations agent_correction_observations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_correction_observations
    ADD CONSTRAINT agent_correction_observations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_correction_observations agent_correction_observations_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_correction_observations
    ADD CONSTRAINT agent_correction_observations_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_correction_progress agent_correction_progress_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_correction_progress
    ADD CONSTRAINT agent_correction_progress_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_correction_progress agent_correction_progress_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_correction_progress
    ADD CONSTRAINT agent_correction_progress_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

-- Name: agent_document_artifact_bindings agent_document_artifact_bindings_artifact_id_version_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_artifact_bindings
    ADD CONSTRAINT agent_document_artifact_bindings_artifact_id_version_fkey FOREIGN KEY (artifact_id, version) REFERENCES public.agent_document_artifacts(id, version);

-- Name: agent_document_artifact_bindings agent_document_artifact_bindings_proposal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_artifact_bindings
    ADD CONSTRAINT agent_document_artifact_bindings_proposal_id_fkey FOREIGN KEY (proposal_id) REFERENCES public.agent_proposals(id);

-- Name: agent_document_artifact_usage agent_document_artifact_usage_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_artifact_usage
    ADD CONSTRAINT agent_document_artifact_usage_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_document_artifacts agent_document_artifacts_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_artifacts
    ADD CONSTRAINT agent_document_artifacts_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_document_candidate_calls agent_document_candidate_calls_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_candidate_calls
    ADD CONSTRAINT agent_document_candidate_calls_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_document_candidate_decisions agent_document_candidate_decisions_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_candidate_decisions
    ADD CONSTRAINT agent_document_candidate_decisions_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_document_candidate_versions agent_document_candidate_versions_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_candidate_versions
    ADD CONSTRAINT agent_document_candidate_versions_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.agent_document_candidates(id);

-- Name: agent_document_candidates agent_document_candidates_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_candidates
    ADD CONSTRAINT agent_document_candidates_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_document_repair_usage agent_document_repair_usage_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_document_repair_usage
    ADD CONSTRAINT agent_document_repair_usage_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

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

-- Name: agent_mcp_grants agent_mcp_grants_connection_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_mcp_grants
    ADD CONSTRAINT agent_mcp_grants_connection_id_owner_id_fkey FOREIGN KEY (connection_id, owner_id) REFERENCES public.agent_mcp_connections(id, owner_id);

-- Name: agent_memories agent_memories_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_memories agent_memories_source_conversation_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_source_conversation_id_owner_id_fkey FOREIGN KEY (source_conversation_id, owner_id) REFERENCES public.agent_conversations(id, owner_id);

-- Name: agent_memory_operations agent_memory_operations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_memory_operations
    ADD CONSTRAINT agent_memory_operations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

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

-- Name: agent_model_configuration_versions agent_model_configuration_versions_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_configuration_versions
    ADD CONSTRAINT agent_model_configuration_versions_id_fkey FOREIGN KEY (id) REFERENCES public.configured_models(id);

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

-- Name: agent_model_references agent_model_references_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_references
    ADD CONSTRAINT agent_model_references_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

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

-- Name: agent_model_settings agent_model_settings_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_settings
    ADD CONSTRAINT agent_model_settings_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_model_tool_calls agent_model_tool_calls_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_model_tool_calls
    ADD CONSTRAINT agent_model_tool_calls_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_operations agent_operations_proposal_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_operations
    ADD CONSTRAINT agent_operations_proposal_id_owner_id_fkey FOREIGN KEY (proposal_id, owner_id) REFERENCES public.agent_proposals(id, owner_id);

-- Name: agent_proposals agent_proposals_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_proposals
    ADD CONSTRAINT agent_proposals_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES public.assets(id);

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

-- Name: agent_skill_preferences agent_skill_preferences_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_skill_preferences
    ADD CONSTRAINT agent_skill_preferences_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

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

-- Name: agent_task_materials agent_task_materials_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_materials
    ADD CONSTRAINT agent_task_materials_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES public.assets(id);

-- Name: agent_task_materials agent_task_materials_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_materials
    ADD CONSTRAINT agent_task_materials_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_task_mcp_tools agent_task_mcp_tools_connection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_mcp_tools
    ADD CONSTRAINT agent_task_mcp_tools_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.agent_mcp_connections(id);

-- Name: agent_task_mcp_tools agent_task_mcp_tools_grant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_mcp_tools
    ADD CONSTRAINT agent_task_mcp_tools_grant_id_fkey FOREIGN KEY (grant_id) REFERENCES public.agent_mcp_grants(id);

-- Name: agent_task_mcp_tools agent_task_mcp_tools_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_task_mcp_tools
    ADD CONSTRAINT agent_task_mcp_tools_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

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

-- Name: agent_tasks agent_tasks_model_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tasks
    ADD CONSTRAINT agent_tasks_model_id_fkey FOREIGN KEY (model_id) REFERENCES public.configured_models(id);

-- Name: agent_tavily_research agent_tavily_research_task_id_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tavily_research
    ADD CONSTRAINT agent_tavily_research_task_id_owner_id_fkey FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id);

-- Name: agent_tool_asks agent_tool_asks_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_asks
    ADD CONSTRAINT agent_tool_asks_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id);

-- Name: agent_tool_asks agent_tool_asks_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_tool_asks
    ADD CONSTRAINT agent_tool_asks_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.agent_tasks(id);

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

-- Name: agent_workspace_outputs agent_workspace_outputs_asset_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.agent_workspace_outputs
    ADD CONSTRAINT agent_workspace_outputs_asset_fkey FOREIGN KEY (asset_id, owner_id) REFERENCES public.assets(id, owner_id);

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

-- Name: configured_models configured_models_connection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.configured_models
    ADD CONSTRAINT configured_models_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.model_connections(id);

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
