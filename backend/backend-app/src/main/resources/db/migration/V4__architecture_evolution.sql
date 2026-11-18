-- Wave 2 架构演进增量迁移：
-- 1) 将已下线的 Agent 校验表归档，保留已有记录；
-- 2) 收紧 agent_tasks.kind 与 requested_kind 为单轨 'agent'（同时修正默认值为 'agent'）；
-- 3) 启用 pg_trgm 并为 knowledge / capture 的 lower(...) LIKE ESCAPE '\' 检索条件建立 GIN trigram 索引。

ALTER TABLE public.agent_completion_checks RENAME TO agent_completion_checks_history;

UPDATE public.agent_tasks
SET kind = 'agent'
WHERE (kind)::text <> 'agent'::text;

UPDATE public.agent_tasks
SET requested_kind = 'agent'
WHERE (requested_kind)::text <> 'agent'::text;

ALTER TABLE public.agent_tasks
    ALTER COLUMN kind SET DEFAULT 'agent'::character varying;

ALTER TABLE public.agent_tasks
    DROP CONSTRAINT IF EXISTS agent_tasks_kind_check;

ALTER TABLE public.agent_tasks
    DROP CONSTRAINT IF EXISTS agent_tasks_requested_kind_check;

ALTER TABLE public.agent_tasks
    ADD CONSTRAINT agent_tasks_kind_check CHECK (((kind)::text = 'agent'::text));

ALTER TABLE public.agent_tasks
    ADD CONSTRAINT agent_tasks_requested_kind_check CHECK (((requested_kind)::text = 'agent'::text));

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX knowledge_documents_title_trgm_idx
    ON public.knowledge_documents USING gin (lower(title) gin_trgm_ops)
    WHERE (trashed_at IS NULL);

CREATE INDEX knowledge_documents_search_text_trgm_idx
    ON public.knowledge_documents USING gin (lower(search_text) gin_trgm_ops)
    WHERE (trashed_at IS NULL);

CREATE INDEX knowledge_document_blocks_text_trgm_idx
    ON public.knowledge_document_blocks USING gin (lower(text) gin_trgm_ops);

CREATE INDEX knowledge_tags_name_trgm_idx
    ON public.knowledge_tags USING gin (lower((name)::text) gin_trgm_ops);

CREATE INDEX captures_raw_text_trgm_idx
    ON public.captures USING gin (lower(raw_text) gin_trgm_ops)
    WHERE (trashed_at IS NULL);

CREATE INDEX captures_user_title_trgm_idx
    ON public.captures USING gin (lower(COALESCE(user_title, ''::text)) gin_trgm_ops)
    WHERE (trashed_at IS NULL);

CREATE INDEX captures_note_trgm_idx
    ON public.captures USING gin (lower(COALESCE(note, ''::text)) gin_trgm_ops)
    WHERE (trashed_at IS NULL);

CREATE INDEX captures_source_hostname_trgm_idx
    ON public.captures USING gin (lower(COALESCE(source_hostname, ''::text)) gin_trgm_ops)
    WHERE (trashed_at IS NULL);
