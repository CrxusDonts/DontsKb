-- 只保留本人的独立任务原话。定时计划、队列转作 steer 的合成消息、返工和来源分支不能贡献偏好。
CREATE VIEW agent_memory_review_sources AS
SELECT m.id AS message_id, m.owner_id, m.conversation_id, t.id AS task_id, m.created_at, m.content, t.status AS task_status
FROM agent_conversation_messages m
JOIN agent_tasks t ON t.id = m.linked_task_id AND t.owner_id = m.owner_id
    AND t.conversation_id = m.conversation_id
LEFT JOIN agent_memory_settings s ON s.owner_id = m.owner_id
WHERE m.role = 'user' AND m.kind = 'user_input'
    AND m.request_fingerprint IS NOT NULL AND m.operation_id IS NOT NULL
    AND t.parent_task_id IS NULL AND t.rework_of_task_id IS NULL AND t.source_ref_json IS NULL
    AND t.queue_disposition IS NULL
    AND NOT EXISTS (SELECT 1 FROM agent_schedule_occurrences o WHERE o.task_id = t.id)
    AND COALESCE(s.enabled, true)
    AND (s.evidence_after IS NULL OR m.created_at > s.evidence_after OR m.id = s.evidence_message_id)
    AND m.created_at >= statement_timestamp() - INTERVAL '90 days'
    AND ((m.action = 'new_task' AND m.id = t.trigger_message_id AND m.operation_id = t.operation_id)
        OR (m.action = 'steer' AND m.target_task_id = t.id AND EXISTS (
            SELECT 1 FROM agent_task_actions a
            WHERE a.task_id = t.id AND a.operation_id = m.operation_id AND a.kind = 'steer'
                AND a.base_revision = m.target_goal_revision AND a.instruction = m.content)));

-- 用户请求常在首个模型预约数分钟前入队。等到本条原话之后确有前台请求才可在运行中回顾；
-- 已终态的任务由模型适配器判断原绑定是否仍获准。
CREATE VIEW agent_memory_reviews_waiting_for_model AS
SELECT s.message_id FROM agent_memory_review_sources s
WHERE s.task_status IN ('queued','running')
    AND NOT EXISTS (
        SELECT 1 FROM agent_model_reservations r
        JOIN agent_model_request_bindings b ON b.request_id = r.operation_id
            AND b.task_id = r.task_id AND b.owner_id = r.owner_id AND b.run_id = r.run_id
        WHERE r.task_id = s.task_id AND r.owner_id = s.owner_id AND b.created_at >= s.created_at);

CREATE TABLE agent_memory_reviews (
    message_id varchar(36) PRIMARY KEY REFERENCES agent_conversation_messages(id) ON DELETE CASCADE,
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    source_created_at timestamptz NOT NULL,
    available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    claim_token uuid,
    lease_until timestamptz,
    attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
    finished_at timestamptz,
    last_failure varchar(24) CHECK (last_failure IN ('model_unavailable','model_failed','timeout','processing_failed','lease_expired')),
    CHECK ((lease_until IS NULL) = (claim_token IS NULL)),
    CHECK (finished_at IS NULL OR claim_token IS NULL)
);
CREATE UNIQUE INDEX agent_memory_reviews_owner_claim ON agent_memory_reviews(owner_id)
    WHERE claim_token IS NOT NULL;
CREATE INDEX agent_memory_reviews_available ON agent_memory_reviews(available_at, message_id)
    WHERE finished_at IS NULL;
CREATE INDEX agent_memory_reviews_owner_pending ON agent_memory_reviews(owner_id, source_created_at, message_id)
    WHERE finished_at IS NULL;
CREATE INDEX agent_memory_reviews_expiry ON agent_memory_reviews(source_created_at);

-- 只记录迁移边界。启动后的低频维护按账号游标分批读取，迁移本身不扫描或锁定历史消息。
CREATE TABLE agent_memory_review_backfill (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    cutoff timestamptz NOT NULL DEFAULT clock_timestamp(),
    after_owner varchar(36) NOT NULL DEFAULT '',
    completed boolean NOT NULL DEFAULT false
);
INSERT INTO agent_memory_review_backfill DEFAULT VALUES;
