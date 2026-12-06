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
