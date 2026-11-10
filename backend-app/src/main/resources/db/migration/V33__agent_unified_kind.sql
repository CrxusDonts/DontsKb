-- 先撤下旧约束，再把尚未解析的自动任务接入统一执行入口。
ALTER TABLE agent_tasks DROP CONSTRAINT agent_tasks_kind_check;
ALTER TABLE agent_tasks DROP CONSTRAINT agent_tasks_requested_kind_check;
UPDATE agent_tasks SET kind = 'agent' WHERE kind = 'auto';
UPDATE agent_tasks SET requested_kind = 'agent' WHERE requested_kind = 'auto';
-- requested_kind 仅保留历史投影，新任务不再显式写入或依赖该列。
ALTER TABLE agent_tasks ALTER COLUMN requested_kind SET DEFAULT 'agent';
ALTER TABLE agent_tasks ADD CONSTRAINT agent_tasks_kind_check
    CHECK (kind IN ('agent','answer','research','edit','collect','action'));
ALTER TABLE agent_tasks ADD CONSTRAINT agent_tasks_requested_kind_check
    CHECK (requested_kind IN ('agent','answer','research','edit','collect','action'));
