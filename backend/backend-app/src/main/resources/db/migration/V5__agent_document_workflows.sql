ALTER TABLE agent_tasks
  ADD COLUMN workflow_input jsonb,
  ADD COLUMN workflow_checkpoint jsonb;
