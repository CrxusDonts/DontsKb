-- 领取时锁定任务并重验执行态；远端删除仍在事务外，过期领取可重试。
ALTER TABLE agent_workspace_checkpoints DROP CONSTRAINT agent_workspace_checkpoints_state_check;
ALTER TABLE agent_workspace_checkpoints ADD CONSTRAINT agent_workspace_checkpoints_state_check
 CHECK(state IN ('preparing','saved','expiring','expired'));
ALTER TABLE agent_workspace_checkpoints ADD COLUMN cleanup_after timestamptz NOT NULL DEFAULT now();
ALTER TABLE agent_sandbox_commands ALTER COLUMN call_id TYPE varchar(200);
ALTER TABLE agent_code_operations ALTER COLUMN operation_id TYPE varchar(200);
ALTER TABLE agent_workspace_checkpoints ALTER COLUMN operation_id TYPE varchar(240);
CREATE INDEX agent_sandbox_latest_task ON agent_sandbox_runs(task_id,created_at DESC,id DESC);
CREATE INDEX agent_code_owner_page ON agent_code_artifacts(owner_id,id);
CREATE INDEX agent_code_skill_reverse_bindings ON agent_code_skill_bindings(owner_id,skill_id);

-- 拼写错误必须失败，不能默认为时间预算。
CREATE OR REPLACE FUNCTION agent_budget_limit(task varchar, metric varchar) RETURNS integer LANGUAGE plpgsql STABLE AS $$
DECLARE enabled boolean;
BEGIN
 IF metric IS NULL OR metric NOT IN ('model','tools','millis') THEN
  RAISE EXCEPTION 'Unknown agent budget metric' USING ERRCODE='22023';
 END IF;
 SELECT COALESCE((SELECT (options->>'enabled')::boolean FROM agent_task_sandbox WHERE task_id=task),false) INTO enabled;
 RETURN CASE metric
 WHEN 'model' THEN CASE WHEN enabled THEN 30 ELSE 12 END
 WHEN 'tools' THEN CASE WHEN enabled THEN 80 ELSE 32 END
 WHEN 'millis' THEN CASE WHEN enabled THEN 600000 ELSE 300000 END END;
END
$$;
