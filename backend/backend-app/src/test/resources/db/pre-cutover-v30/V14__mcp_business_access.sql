ALTER TABLE public.agent_proposals
    DROP CONSTRAINT agent_proposals_kind_check,
    ADD CONSTRAINT agent_proposals_kind_check CHECK (kind IN (
      'document_edit', 'document_create', 'capture_note', 'mcp_action', 'user_input', 'mcp_access'));

ALTER TABLE public.agent_operations
    DROP CONSTRAINT agent_operations_action_check,
    ADD CONSTRAINT agent_operations_action_check CHECK (action IN (
      'confirm', 'reject', 'reconcile', 'respond', 'authorize_mcp'));

CREATE TABLE public.agent_mcp_business_grants (
    id varchar(36) PRIMARY KEY,
    owner_id varchar(36) NOT NULL REFERENCES public.identity_accounts(id),
    connection_id varchar(36) NOT NULL REFERENCES public.agent_mcp_connections(id),
    resource varchar(150) NOT NULL,
    catalog_hash varchar(64) NOT NULL,
    tools jsonb NOT NULL CHECK (jsonb_typeof(tools) = 'array'),
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    UNIQUE (id, owner_id, connection_id)
);

CREATE UNIQUE INDEX agent_mcp_business_grants_active_uq
    ON public.agent_mcp_business_grants(owner_id, connection_id, resource)
    WHERE revoked_at IS NULL;

CREATE TABLE public.agent_task_mcp_business_access (
    task_id varchar(36) NOT NULL,
    owner_id varchar(36) NOT NULL,
    goal_revision bigint NOT NULL CHECK (goal_revision > 0),
    connection_id varchar(36) NOT NULL,
    grant_id varchar(36) NOT NULL,
    tool_name varchar(200) NOT NULL,
    catalog_hash varchar(64) NOT NULL,
    PRIMARY KEY (task_id, goal_revision, grant_id, tool_name),
    FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id),
    FOREIGN KEY (grant_id, owner_id, connection_id)
      REFERENCES public.agent_mcp_business_grants(id, owner_id, connection_id)
);

CREATE INDEX agent_task_mcp_business_call_idx ON public.agent_task_mcp_business_access
    (owner_id, task_id, goal_revision, connection_id, tool_name);
