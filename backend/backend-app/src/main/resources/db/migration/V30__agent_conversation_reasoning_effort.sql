-- 1. 会话级思考强度覆盖（NULL 表示跟随当前绑定模型默认配置）与创建幂等指纹列
ALTER TABLE public.agent_conversations
    ADD COLUMN reasoning_effort character varying(16),
    ADD COLUMN initial_reasoning_effort character varying(16),
    ADD CONSTRAINT agent_conversations_reasoning_effort_check CHECK (
        reasoning_effort IS NULL OR reasoning_effort IN ('none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max')
    ),
    ADD CONSTRAINT agent_conversations_initial_reasoning_effort_check CHECK (
        initial_reasoning_effort IS NULL OR initial_reasoning_effort IN ('none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max')
    );

-- 2. 扩展会话增量事件类型约束以支持多端实时同步思考强度变更
ALTER TABLE public.agent_events
    DROP CONSTRAINT agent_events_kind_check,
    ADD CONSTRAINT agent_events_kind_check CHECK (((kind)::text = ANY (ARRAY[
        ('message'::character varying)::text,
        ('delivery'::character varying)::text,
        ('task'::character varying)::text,
        ('message_delta'::character varying)::text,
        ('message_closed'::character varying)::text,
        ('thinking_delta'::character varying)::text,
        ('result'::character varying)::text,
        ('error'::character varying)::text,
        ('activity'::character varying)::text,
        ('approval'::character varying)::text,
        ('sandbox_state'::character varying)::text,
        ('workspace_checkpointed'::character varying)::text,
        ('workspace_output'::character varying)::text,
        ('sandbox_command'::character varying)::text,
        ('schedule_changed'::character varying)::text,
        ('approval_mode_changed'::character varying)::text,
        ('reasoning_effort_changed'::character varying)::text
    ])));

-- 3. 支撑会话级已结算 Prompt 缓存命中率聚合的覆盖部分索引
CREATE INDEX idx_agent_model_reservations_task_settled_tokens
    ON public.agent_model_reservations (task_id)
    INCLUDE (input_tokens, cached_tokens)
    WHERE settled = true AND input_tokens IS NOT NULL AND input_tokens > 0;
