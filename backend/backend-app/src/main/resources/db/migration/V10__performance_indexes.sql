-- Incremental performance indexes for Agent snapshots, SSE replay bounds,
-- workspace reads, lease sweeps, and active knowledge document tree queries.

CREATE INDEX agent_tool_attempts_task_run_idx
  ON public.agent_tool_attempts (task_id, run_id);

CREATE INDEX agent_external_operations_task_idx
  ON public.agent_external_operations (task_id);

CREATE INDEX agent_tasks_conversation_created_idx
  ON public.agent_tasks (conversation_id, created_at, id);

CREATE INDEX agent_stream_messages_open_goal_idx
  ON public.agent_stream_messages (task_id, goal_revision, ordinal DESC)
  WHERE closed_sequence IS NULL;

CREATE INDEX agent_workspace_checkpoints_saved_lookup_idx
  ON public.agent_workspace_checkpoints (task_id, owner_id, goal_revision, created_at DESC, id DESC)
  WHERE state = 'saved';

CREATE INDEX agent_sandbox_commands_goal_order_idx
  ON public.agent_sandbox_commands (owner_id, task_id, goal_revision, created_at, call_id);

CREATE INDEX agent_runs_running_lease_idx
  ON public.agent_runs (lease_until)
  WHERE status = 'running';

CREATE INDEX knowledge_documents_owner_active_created_idx
  ON public.knowledge_documents (owner_id, created_at, id)
  WHERE trashed_at IS NULL;

CREATE INDEX agent_events_expiring_idx
  ON public.agent_events (conversation_id, expires_at, sequence DESC)
  WHERE expires_at IS NOT NULL;
