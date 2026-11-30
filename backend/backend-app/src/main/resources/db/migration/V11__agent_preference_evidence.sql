ALTER TABLE agent_memories
    ADD COLUMN preference_key varchar(64) NOT NULL,
    ADD COLUMN preference_topic varchar(80),
    ADD COLUMN scope varchar(100),
    ADD COLUMN source_task_id varchar(36) REFERENCES agent_tasks (id) ON DELETE SET NULL,
    ADD CONSTRAINT agent_memories_preference_key_check CHECK (preference_key ~ '^[0-9a-f]{64}$'),
    ADD CONSTRAINT agent_memories_active_topic_check CHECK (
        revoked_at IS NOT NULL OR (preference_topic IS NOT NULL AND char_length(preference_topic) > 0));

CREATE UNIQUE INDEX agent_memories_active_preference_key
    ON agent_memories (owner_id, preference_key)
    WHERE revoked_at IS NULL;

CREATE INDEX agent_memories_preference_history
    ON agent_memories (owner_id, preference_key, updated_at DESC);

ALTER TABLE agent_memory_settings
    ALTER COLUMN enabled SET DEFAULT true,
    ADD COLUMN evidence_after timestamptz,
    ADD COLUMN evidence_message_id varchar(36);

CREATE TABLE agent_preference_observations (
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts (id),
    preference_key varchar(64) NOT NULL,
    assertion_hash varchar(64) NOT NULL,
    task_id varchar(36) NOT NULL REFERENCES agent_tasks (id) ON DELETE CASCADE,
    observed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (owner_id, preference_key)
);
