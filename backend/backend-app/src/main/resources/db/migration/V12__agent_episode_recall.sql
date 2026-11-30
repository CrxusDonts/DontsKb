-- Episodes reuse the current authoritative task and delivery records.
CREATE INDEX agent_episode_task_text_idx ON public.agent_tasks USING gin (
    (lower(goal || ' ' || original_goal || ' ' || coalesce(answer, ''))) public.gin_trgm_ops
)
WHERE status IN ('completed', 'blocked', 'cancelled');

CREATE INDEX agent_episode_owner_tasks_idx
    ON public.agent_tasks (owner_id, updated_at DESC, id)
    WHERE status IN ('completed', 'blocked', 'cancelled');

CREATE INDEX agent_episode_delivery_label_idx
    ON public.agent_task_deliveries USING gin ((lower(label)) public.gin_trgm_ops);
