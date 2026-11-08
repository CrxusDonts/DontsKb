-- 保留提交类型，运行类型在当前租约内仅解析一次。
ALTER TABLE agent_tasks ADD COLUMN requested_kind varchar(16) NOT NULL DEFAULT 'answer';
UPDATE agent_tasks SET requested_kind = kind;
ALTER TABLE agent_tasks DROP CONSTRAINT agent_tasks_kind_check;
ALTER TABLE agent_tasks ADD CONSTRAINT agent_tasks_kind_check
    CHECK (kind IN ('auto','answer','research','edit','collect','action'));
ALTER TABLE agent_tasks ADD CONSTRAINT agent_tasks_requested_kind_check
    CHECK (requested_kind IN ('auto','answer','research','edit','collect','action'));
ALTER TABLE agent_events DROP CONSTRAINT agent_events_kind_check;
ALTER TABLE agent_events ADD CONSTRAINT agent_events_kind_check
    CHECK (kind IN ('task','message_delta','result','error','activity','approval','kind_resolved'));
