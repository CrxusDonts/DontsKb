-- 连接配置与授权权威数据只在PG；远程写入工具不允许通过hint或会话授权降级。
CREATE TABLE agent_mcp_connections (
 id varchar(36) PRIMARY KEY, owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
 name varchar(80) NOT NULL, profile varchar(80) NOT NULL, credential text, fingerprint varchar(64) NOT NULL,
 catalog jsonb NOT NULL DEFAULT '[]', revision bigint NOT NULL DEFAULT 1,
 tested_at timestamptz,error_code varchar(64),revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,owner_id)
);
CREATE TABLE agent_mcp_grants (
 id varchar(36) PRIMARY KEY,owner_id varchar(36) NOT NULL,connection_id varchar(36) NOT NULL,
 tool_name varchar(200) NOT NULL,session_digest varchar(64) NOT NULL,
 resource_scope varchar(64) NOT NULL CHECK(resource_scope='read-only-connection'),
 created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL,revoked_at timestamptz,
 FOREIGN KEY(connection_id,owner_id) REFERENCES agent_mcp_connections(id,owner_id),
 CHECK(expires_at>created_at AND expires_at<=created_at+interval '1 hour')
);
CREATE TABLE agent_task_mcp_tools (
 task_id varchar(36) NOT NULL REFERENCES agent_tasks(id),connection_id varchar(36) NOT NULL REFERENCES agent_mcp_connections(id),
 tool_name varchar(200) NOT NULL,catalog_hash varchar(64) NOT NULL,grant_id varchar(36) NOT NULL REFERENCES agent_mcp_grants(id),
 PRIMARY KEY(task_id,connection_id,tool_name)
);
CREATE TABLE agent_mcp_calls (
 id varchar(36) PRIMARY KEY,task_id varchar(36) NOT NULL REFERENCES agent_tasks(id),run_id varchar(36) NOT NULL REFERENCES agent_runs(id),
 owner_id varchar(36) NOT NULL,goal_revision bigint NOT NULL,call_id varchar(200) NOT NULL,connection_id varchar(36) NOT NULL,
 tool_name varchar(200) NOT NULL,status varchar(24) NOT NULL CHECK(status IN ('started','succeeded','failed','unknown')),
 result_hash varchar(64),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(task_id,goal_revision,call_id),FOREIGN KEY(connection_id,owner_id) REFERENCES agent_mcp_connections(id,owner_id)
);
ALTER TABLE agent_task_materials ADD COLUMN external_source varchar(300);
ALTER TABLE agent_task_materials DROP CONSTRAINT agent_material_source;
ALTER TABLE agent_task_materials ADD CONSTRAINT agent_material_source CHECK(num_nonnulls(document_id,capture_id,external_source)=1);
