-- Legacy continuations kept the task associated with its original run.
-- Only repair that association; preserve the original request and all task facts.
WITH latest AS (
  SELECT DISTINCT ON (conversation_id, task_id) conversation_id, task_id, id
  FROM agent_runs
  ORDER BY conversation_id, task_id, sequence DESC
)
UPDATE agent_tasks AS task
SET run_id = latest.id
FROM latest
WHERE task.conversation_id = latest.conversation_id
  AND task.id = latest.task_id
  AND task.run_id IS DISTINCT FROM latest.id;
