-- 历史 references_json 没有记录用途、发送时标题。保留原值，新增快照从新发送的消息开始。
ALTER TABLE agent_conversation_messages
    ADD COLUMN sent_references jsonb NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(sent_references) = 'array');

-- 从未修改过目标的任务，其累计阅读只能发生在第一次修订。
INSERT INTO agent_task_material_reads
    (owner_id, task_id, goal_revision, source_task_id, material_id, max_read_offset, touched_at)
SELECT m.owner_id, m.task_id, 1, m.task_id, m.id, m.read_characters, m.last_touched_at
FROM agent_task_materials m
JOIN agent_tasks t ON t.id = m.task_id AND t.owner_id = m.owner_id
WHERE t.goal_revision = 1 AND m.read_characters > 0
ON CONFLICT DO NOTHING;

CREATE INDEX agent_schedules_account_page ON agent_schedules(owner_id, created_at DESC, id);
