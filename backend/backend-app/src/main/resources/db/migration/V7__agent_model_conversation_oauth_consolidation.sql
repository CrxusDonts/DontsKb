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
