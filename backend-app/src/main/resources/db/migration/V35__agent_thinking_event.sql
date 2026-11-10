-- 思考只占事件载荷与独立预算，不进入回答或部分回答字段。
ALTER TABLE agent_tasks ADD COLUMN thinking_bytes integer NOT NULL DEFAULT 0
    CHECK (thinking_bytes BETWEEN 0 AND 65537);

UPDATE agent_events SET kind = 'activity' WHERE kind = 'kind_resolved';
ALTER TABLE agent_events DROP CONSTRAINT agent_events_kind_check;
ALTER TABLE agent_events ADD CONSTRAINT agent_events_kind_check
    CHECK (kind IN ('task','message_delta','thinking_delta','result','error','activity','approval'));
