ALTER TABLE public.agent_conversations
    ADD COLUMN title_manually_set boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.agent_conversations.title_manually_set IS '用户已手动命名，首次活动不再自动设置标题';
