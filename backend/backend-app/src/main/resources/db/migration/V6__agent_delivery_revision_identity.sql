-- 同一个任务目标在多轮引导中沿用 deliveryId，各修订保留独立的核验快照。
ALTER TABLE agent_task_deliveries
    DROP CONSTRAINT agent_task_deliveries_pkey,
    ADD PRIMARY KEY (task_id, goal_revision, id);
