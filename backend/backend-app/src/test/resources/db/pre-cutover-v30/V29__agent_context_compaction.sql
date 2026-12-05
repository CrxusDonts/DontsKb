-- 1. 执行轨迹允许记录任务内上下文压缩节点
ALTER TABLE agent_execution_items
    DROP CONSTRAINT IF EXISTS agent_execution_items_kind_check,
    ADD CONSTRAINT agent_execution_items_kind_check
        CHECK (kind IN ('tool', 'message', 'compaction'));

-- 2. 会话消息允许记录系统级上下文压缩摘要边界
ALTER TABLE agent_conversation_messages
    DROP CONSTRAINT IF EXISTS agent_conversation_messages_role_check,
    ADD CONSTRAINT agent_conversation_messages_role_check
        CHECK (role IN ('user', 'assistant', 'system'));

ALTER TABLE agent_conversation_messages
    DROP CONSTRAINT IF EXISTS agent_conversation_messages_kind_check,
    ADD CONSTRAINT agent_conversation_messages_kind_check
        CHECK (kind IN ('user_input', 'status_reply', 'compaction_summary'));

-- 3. 分支冻结历史支持保留原消息分类，以便分支平滑继承会话压缩摘要边界
ALTER TABLE agent_fork_messages
    ADD COLUMN IF NOT EXISTS message_kind varchar(24);

-- 4. 手动会话级上下文压缩记录表（按账号、会话与操作标识幂等）
CREATE TABLE agent_conversation_compactions (
    id varchar(36) PRIMARY KEY,
    conversation_id varchar(36) NOT NULL,
    owner_id varchar(36) NOT NULL,
    operation_id varchar(36) NOT NULL,
    request_hash varchar(64) NOT NULL,
    anchor_task_id varchar(36),
    anchor_created_at timestamptz NOT NULL,
    compacted_turns integer NOT NULL CHECK (compacted_turns >= 1),
    source_chars integer NOT NULL CHECK (source_chars >= 0),
    summary_chars integer NOT NULL CHECK (summary_chars >= 1),
    instruction varchar(500),
    summary_text text NOT NULL CHECK (octet_length(summary_text) <= 65536),
    message_id varchar(36) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_id, conversation_id, operation_id),
    UNIQUE (message_id),
    FOREIGN KEY (conversation_id, owner_id)
        REFERENCES agent_conversations (id, owner_id) ON DELETE CASCADE,
    FOREIGN KEY (anchor_task_id)
        REFERENCES agent_tasks (id) ON DELETE SET NULL,
    FOREIGN KEY (message_id)
        REFERENCES agent_conversation_messages (id) ON DELETE CASCADE
);

CREATE INDEX idx_agent_conversation_compactions_conv_created
    ON agent_conversation_compactions (owner_id, conversation_id, created_at DESC);
