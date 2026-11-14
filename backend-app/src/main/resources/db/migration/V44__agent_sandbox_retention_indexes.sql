-- 仅索引新增执行记录；不改已应用的旧业务结构，也不删除数据。
CREATE INDEX asset_ephemeral_due ON asset_ephemeral_objects(expires_at,id) WHERE state='stored';
CREATE INDEX agent_code_task_versions ON agent_code_versions(task_id,goal_revision,artifact_id,version DESC);
CREATE INDEX agent_sandbox_run_commands ON agent_sandbox_commands(owner_id,sandbox_run_id,created_at,call_id);
