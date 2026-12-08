ALTER TABLE public.agent_tasks
    ADD COLUMN superseded_by_task_id character varying(36);

CREATE UNIQUE INDEX idx_agent_tasks_superseded_by_task_id
    ON public.agent_tasks (superseded_by_task_id)
    WHERE superseded_by_task_id IS NOT NULL;

CREATE INDEX idx_agent_tasks_conversation_active_lineage
    ON public.agent_tasks (conversation_id, created_at, id)
    WHERE superseded_by_task_id IS NULL;

ALTER TABLE public.agent_conversations
    ADD COLUMN auto_titled_task_id character varying(36);
