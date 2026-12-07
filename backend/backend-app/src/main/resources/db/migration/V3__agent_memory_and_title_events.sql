-- 扩展会话事件类型以支持记忆变更回执与会话标题变更广播，并收紧后台记忆回顾视图等待来源任务结束（零新增表）。

ALTER TABLE public.agent_events
    DROP CONSTRAINT IF EXISTS agent_events_kind_check;

ALTER TABLE public.agent_events
    ADD CONSTRAINT agent_events_kind_check CHECK (
        (kind)::text = ANY (
            ARRAY[
                'message'::text,
                'delivery'::text,
                'task'::text,
                'message_delta'::text,
                'message_closed'::text,
                'thinking_delta'::text,
                'result'::text,
                'error'::text,
                'activity'::text,
                'approval'::text,
                'sandbox_state'::text,
                'workspace_checkpointed'::text,
                'workspace_output'::text,
                'sandbox_command'::text,
                'schedule_changed'::text,
                'approval_mode_changed'::text,
                'reasoning_effort_changed'::text,
                'memory_updated'::text,
                'title_changed'::text
            ]
        )
    );

-- 后台记忆回顾必须等待来源任务退出所有活跃态（queued / running / stopping / waiting_confirmation），
-- 彻底消除与前台 memory 工具并发双写竞态。
CREATE OR REPLACE VIEW public.agent_memory_reviews_waiting_for_model AS
SELECT s.message_id
FROM public.agent_memory_review_sources s
WHERE (s.task_status)::text = ANY (
    ARRAY[
        'queued'::text,
        'running'::text,
        'stopping'::text,
        'waiting_confirmation'::text
    ]
);
