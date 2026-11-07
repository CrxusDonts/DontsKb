-- 产品任务事实与 AgentScope 执行状态分别保存；不迁移或读取旧 Pi 数据。
CREATE TABLE agent_conversations (
 id varchar(36) PRIMARY KEY,
 owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
 operation_id varchar(36) NOT NULL,
 title varchar(200) NOT NULL,
 sequence bigint NOT NULL DEFAULT 0 CHECK (sequence >= 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (owner_id, operation_id), UNIQUE (id, owner_id)
);
CREATE INDEX agent_conversations_owner_updated ON agent_conversations(owner_id, updated_at DESC, id);

CREATE TABLE model_connections (
 id varchar(64) PRIMARY KEY,
 provider varchar(32) NOT NULL CHECK (provider = 'openai-compatible'),
 endpoint text NOT NULL,
 credential_ref varchar(64) NOT NULL CHECK (credential_ref = 'server-primary'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE configured_models (
 id varchar(64) PRIMARY KEY,
 connection_id varchar(64) NOT NULL REFERENCES model_connections(id),
 model_name varchar(200) NOT NULL,
 config_version varchar(64) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE agent_tasks (
 id varchar(36) PRIMARY KEY,
 conversation_id varchar(36) NOT NULL,
 owner_id varchar(36) NOT NULL,
 operation_id varchar(36) NOT NULL,
 session_digest varchar(64) NOT NULL,
 goal text NOT NULL CHECK (char_length(goal) BETWEEN 1 AND 18000),
 goal_revision bigint NOT NULL DEFAULT 1 CHECK (goal_revision > 0),
 status varchar(24) NOT NULL CHECK (status IN ('queued','running','stopping','completed','blocked','cancelled')),
 model_id varchar(64) NOT NULL REFERENCES configured_models(id),
 model_version varchar(64) NOT NULL,
 partial_text text NOT NULL DEFAULT '' CHECK (octet_length(partial_text) <= 65536),
 answer text,
 blocker varchar(64),
 fence bigint NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (conversation_id, operation_id), UNIQUE (id, owner_id),
 FOREIGN KEY (conversation_id, owner_id) REFERENCES agent_conversations(id, owner_id)
);
CREATE INDEX agent_tasks_queue ON agent_tasks(conversation_id, created_at, id) WHERE status IN ('queued','running','stopping');
CREATE UNIQUE INDEX agent_one_active_task ON agent_tasks(conversation_id) WHERE status IN ('running','stopping');
CREATE TABLE agent_runs (
 id varchar(36) PRIMARY KEY,
 task_id varchar(36) NOT NULL REFERENCES agent_tasks(id),
 fencing bigint NOT NULL,
 status varchar(24) NOT NULL CHECK (status IN ('running','completed','blocked','cancelled')),
 lease_until timestamptz NOT NULL,
 context_json jsonb NOT NULL DEFAULT '[]',
 context_omitted integer NOT NULL DEFAULT 0 CHECK (context_omitted >= 0),
 model_requests integer NOT NULL DEFAULT 0 CHECK (model_requests BETWEEN 0 AND 12),
 active_millis bigint NOT NULL DEFAULT 0 CHECK (active_millis >= 0),
 started_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (task_id, fencing)
);
CREATE TABLE agent_task_results (
 task_id varchar(36) PRIMARY KEY REFERENCES agent_tasks(id),
 goal_revision bigint NOT NULL,
 kind varchar(24) NOT NULL CHECK (kind = 'answer'),
 body text NOT NULL CHECK (octet_length(body) BETWEEN 1 AND 65536),
 completion_check jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE agent_events (
 event_id varchar(36) PRIMARY KEY,
 conversation_id varchar(36) NOT NULL REFERENCES agent_conversations(id),
 task_id varchar(36) NOT NULL REFERENCES agent_tasks(id),
 sequence bigint NOT NULL CHECK (sequence > 0),
 kind varchar(24) NOT NULL CHECK (kind IN ('task','message_delta','result','error')),
 payload jsonb NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz,
 UNIQUE (conversation_id, sequence)
);
CREATE INDEX agent_events_replay ON agent_events(conversation_id, sequence);

-- AgentScope Java 2.0.4 PostgresDialect.sessionStateCreateTableDdls() 的正式结构。
-- 仅启用 JDBC AgentStateStore；不自动建表，不启用本地/Redis store。
CREATE TABLE agent_scope_session_state (
 session_id varchar(255) NOT NULL,
 state_key varchar(255) NOT NULL,
 item_index int NOT NULL DEFAULT 0,
 state_data text NOT NULL,
 version bigint NOT NULL DEFAULT 0,
 created_at timestamp DEFAULT CURRENT_TIMESTAMP,
 updated_at timestamp DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (session_id, state_key, item_index)
);
CREATE INDEX agent_scope_session_state_session_idx ON agent_scope_session_state(session_id);
