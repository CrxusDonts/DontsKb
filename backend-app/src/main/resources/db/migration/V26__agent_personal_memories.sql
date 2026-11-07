-- 已确认个人记忆，不保存模型自行抽取的内容；每次修改有CAS和操作回执。
CREATE TABLE agent_memory_settings (
 owner_id varchar(36) PRIMARY KEY REFERENCES identity_accounts(id), enabled boolean NOT NULL DEFAULT false,
 revision bigint NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE agent_memories (
 id varchar(36) NOT NULL, owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
 content text NOT NULL CHECK(char_length(content)<=1024), source_conversation_id varchar(36),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
 PRIMARY KEY(id), UNIQUE(id,owner_id),
 FOREIGN KEY(source_conversation_id,owner_id) REFERENCES agent_conversations(id,owner_id)
);
CREATE TABLE agent_memory_operations (
 owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id), operation_id varchar(36) NOT NULL,
 fingerprint varchar(64) NOT NULL, result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(owner_id,operation_id)
);
CREATE INDEX agent_memories_active ON agent_memories(owner_id,updated_at) WHERE revoked_at IS NULL;
