-- External writes never participate in a distributed transaction with the product database.
ALTER TABLE agent_tasks DROP CONSTRAINT agent_tasks_kind_check;
ALTER TABLE agent_tasks ADD CONSTRAINT agent_tasks_kind_check CHECK(kind IN ('answer','research','edit','collect','action'));
ALTER TABLE agent_proposals DROP CONSTRAINT agent_proposals_kind_check;
ALTER TABLE agent_proposals ADD CONSTRAINT agent_proposals_kind_check CHECK(kind IN ('document_edit','capture_note','mcp_action'));
ALTER TABLE agent_proposals DROP CONSTRAINT agent_proposals_status_check;
ALTER TABLE agent_proposals ADD CONSTRAINT agent_proposals_status_check CHECK(status IN ('pending','executing','unknown','applied','rejected','conflicted','expired','cancelled'));
ALTER TABLE agent_mcp_grants DROP CONSTRAINT agent_mcp_grants_resource_scope_check;
ALTER TABLE agent_mcp_grants ADD CONSTRAINT agent_mcp_grants_resource_scope_check CHECK(resource_scope IN ('read-only-connection','proposal-only-connection'));
CREATE TABLE agent_external_operations (
 proposal_id varchar(36) PRIMARY KEY,owner_id varchar(36) NOT NULL,task_id varchar(36) NOT NULL,
 connection_id varchar(36) NOT NULL,session_digest varchar(64) NOT NULL,
 status varchar(24) NOT NULL CHECK(status IN ('queued','dispatching','unknown','checking','applied','rejected')),
 mode varchar(12) NOT NULL DEFAULT 'write' CHECK(mode IN ('write','lookup')),
 fencing bigint NOT NULL DEFAULT 0, lease_until timestamptz,
 receipt jsonb, attempts integer NOT NULL DEFAULT 0 CHECK(attempts<=20),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(proposal_id,owner_id) REFERENCES agent_proposals(id,owner_id),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id),
 FOREIGN KEY(connection_id,owner_id) REFERENCES agent_mcp_connections(id,owner_id)
);
CREATE INDEX agent_external_operations_dispatch ON agent_external_operations(status,created_at);

ALTER TABLE agent_operations DROP CONSTRAINT agent_operations_action_check;
ALTER TABLE agent_operations ADD CONSTRAINT agent_operations_action_check CHECK(action IN ('confirm','reject','reconcile'));
