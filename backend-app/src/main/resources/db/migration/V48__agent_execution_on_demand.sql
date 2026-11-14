-- 材料不是执行授权；首次实际使用在任务围栏事务内激活，原用量继续累计。
ALTER TABLE agent_task_sandbox DROP CONSTRAINT agent_task_sandbox_check;
ALTER TABLE agent_task_sandbox ADD COLUMN activated boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION agent_budget_limit(task varchar, metric varchar) RETURNS integer LANGUAGE plpgsql STABLE AS $$
DECLARE activated boolean;
BEGIN
 IF metric IS NULL OR metric NOT IN ('model','tools','millis') THEN
  RAISE EXCEPTION 'Unknown agent budget metric' USING ERRCODE='22023';
 END IF;
 SELECT COALESCE((SELECT a.activated FROM agent_task_sandbox a WHERE task_id=task),false) INTO activated;
 RETURN CASE metric
 WHEN 'model' THEN CASE WHEN activated THEN 30 ELSE 12 END
 WHEN 'tools' THEN CASE WHEN activated THEN 80 ELSE 32 END
 WHEN 'millis' THEN CASE WHEN activated THEN 600000 ELSE 300000 END END;
END
$$;
