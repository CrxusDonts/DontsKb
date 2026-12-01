-- 分支操作沿用 owner/operation 唯一键，来源与锚点是其不可变请求指纹。
ALTER TABLE agent_conversations ADD COLUMN fork_origin jsonb;

-- 只持有文字及其冻结顺序，和来源的任务、附件、权限、路由及事件没有运行时关联。
CREATE TABLE agent_fork_messages (
    conversation_id varchar(36) NOT NULL,
    owner_id varchar(36) NOT NULL,
    ordinal bigint NOT NULL CHECK (ordinal > 0),
    id varchar(36) NOT NULL DEFAULT gen_random_uuid()::text,
    role varchar(16) NOT NULL CHECK (role IN ('user','assistant')),
    content text NOT NULL,
    created_at timestamptz NOT NULL,
    PRIMARY KEY (conversation_id, ordinal),
    UNIQUE (id),
    FOREIGN KEY (conversation_id, owner_id)
        REFERENCES agent_conversations(id, owner_id) ON DELETE CASCADE
);
