-- 为会话级可引用对象索引分配会话内永久单调短句柄（m1/d1/c1/o1/p1/t1），
-- 统一模型侧工具参数、工作集与材料引用标识，避免模型手抄 36 位随机 UUID。

ALTER TABLE public.agent_conversation_references
    ADD COLUMN IF NOT EXISTS short_handle character varying(32);

WITH numbered AS (
    SELECT id,
           CASE ref_type
               WHEN 'material' THEN 'm'
               WHEN 'document' THEN 'd'
               WHEN 'capture' THEN 'c'
               WHEN 'output' THEN 'o'
               WHEN 'proposal' THEN 'p'
               WHEN 'task' THEN 't'
               ELSE 'r'
           END || row_number() OVER (
               PARTITION BY owner_id, conversation_id, ref_type
               ORDER BY touched_at ASC, id ASC
           ) AS assigned_handle
    FROM public.agent_conversation_references
    WHERE short_handle IS NULL
)
UPDATE public.agent_conversation_references r
SET short_handle = n.assigned_handle
FROM numbered n
WHERE r.id = n.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_conversation_references_handle
    ON public.agent_conversation_references (owner_id, conversation_id, short_handle)
    WHERE short_handle IS NOT NULL;

CREATE OR REPLACE FUNCTION public.agent_assign_reference_handle() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    prefix text;
    next_num integer;
BEGIN
    IF NEW.short_handle IS NOT NULL AND NEW.short_handle <> '' THEN
        RETURN NEW;
    END IF;
    PERFORM pg_advisory_xact_lock(
        hashtext('agent.ref.handle:' || NEW.owner_id || ':' || NEW.conversation_id),
        hashtext(NEW.ref_type)
    );
    prefix := CASE NEW.ref_type
        WHEN 'material' THEN 'm'
        WHEN 'document' THEN 'd'
        WHEN 'capture' THEN 'c'
        WHEN 'output' THEN 'o'
        WHEN 'proposal' THEN 'p'
        WHEN 'task' THEN 't'
        ELSE 'r'
    END;
    SELECT COALESCE(MAX(substring(short_handle FROM 2)::integer), 0) + 1
    INTO next_num
    FROM public.agent_conversation_references
    WHERE owner_id = NEW.owner_id
      AND conversation_id = NEW.conversation_id
      AND ref_type = NEW.ref_type
      AND short_handle ~ ('^' || prefix || '[0-9]+$');
    NEW.short_handle := prefix || next_num;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_agent_assign_reference_handle
    ON public.agent_conversation_references;

CREATE TRIGGER trg_agent_assign_reference_handle
    BEFORE INSERT ON public.agent_conversation_references
    FOR EACH ROW
    EXECUTE FUNCTION public.agent_assign_reference_handle();
