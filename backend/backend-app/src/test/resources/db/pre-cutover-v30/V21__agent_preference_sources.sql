-- 用用户实际发言时间决定覆盖顺序，延迟整理时间只作为更新时间。
ALTER TABLE agent_memories ADD COLUMN evidence_at timestamptz;
-- 候选只引用原消息中的一段，不复制对话正文。
ALTER TABLE agent_preference_observations
    ADD COLUMN source_message_id varchar(36) REFERENCES agent_conversation_messages(id) ON DELETE CASCADE,
    ADD COLUMN preference_topic varchar(80),
    ADD COLUMN scope varchar(100),
    ADD COLUMN quote_start integer CHECK (quote_start > 0),
    ADD COLUMN quote_length integer CHECK (quote_length > 0);

CREATE INDEX agent_memories_duplicate_text ON agent_memories (owner_id,scope,md5(btrim(content)))
    WHERE revoked_at IS NULL;
