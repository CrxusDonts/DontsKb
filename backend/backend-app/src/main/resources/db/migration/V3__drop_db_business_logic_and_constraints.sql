-- 将数据库彻底收敛为纯存储与并发原语层：
-- 清除全部外键（146）、CHECK 约束（251）、业务触发器（5）、PL/pgSQL 函数（8）与视图（8）；
-- 保留全部表结构、主键、业务索引、唯一键/幂等键与 NOT NULL 列属性，业务规则与级联删除统一由应用层事务维护。

-- 1. 清除全部业务触发器
DROP TRIGGER IF EXISTS agent_clear_in_flight_model_request_trigger ON public.agent_tasks;
DROP TRIGGER IF EXISTS agent_record_material_reference ON public.agent_task_materials;
DROP TRIGGER IF EXISTS agent_record_output_reference ON public.agent_workspace_outputs;
DROP TRIGGER IF EXISTS agent_record_workspace_output_version ON public.agent_workspace_outputs;
DROP TRIGGER IF EXISTS trg_agent_assign_reference_handle ON public.agent_conversation_references;

-- 2. 清除全部业务 PL/pgSQL 与 SQL 函数（保留 pg_trgm / vector 等扩展自带函数）
DROP FUNCTION IF EXISTS public.agent_assign_reference_handle();
DROP FUNCTION IF EXISTS public.agent_budget_limit(character varying, character varying);
DROP FUNCTION IF EXISTS public.agent_clear_in_flight_model_request();
DROP FUNCTION IF EXISTS public.agent_index_material_reference(public.agent_task_materials);
DROP FUNCTION IF EXISTS public.agent_index_output_reference(public.agent_workspace_outputs);
DROP FUNCTION IF EXISTS public.agent_record_material_reference();
DROP FUNCTION IF EXISTS public.agent_record_output_reference();
DROP FUNCTION IF EXISTS public.agent_record_workspace_output_version();

-- 3. 按依赖顺序清除全部视图
DROP VIEW IF EXISTS public.agent_memory_reviews_waiting_for_model;
DROP VIEW IF EXISTS public.agent_memory_review_sources;
DROP VIEW IF EXISTS public.workspace_object_activity;
DROP VIEW IF EXISTS public.agent_workspace_activity;
DROP VIEW IF EXISTS public.agent_workspace_model_requests;
DROP VIEW IF EXISTS public.capture_workspace_activity;
DROP VIEW IF EXISTS public.knowledge_workspace_activity;
DROP VIEW IF EXISTS public.knowledge_workspace_unnamed_titles;

-- 4. 清除 public 模式下的全部外键约束（contype = 'f'）与 CHECK 约束（contype = 'c'）
--    仅作用于普通/分区业务表，不触碰主键（p）、唯一键（u）、索引与列级 NOT NULL。
DO $$
DECLARE
    rec record;
BEGIN
    FOR rec IN
        SELECT n.nspname AS schema_name,
               c.relname AS table_name,
               con.conname AS constraint_name
        FROM pg_constraint con
        JOIN pg_class c ON c.oid = con.conrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind IN ('r', 'p')
          AND con.contype IN ('f', 'c')
        ORDER BY con.contype, c.relname, con.conname
    LOOP
        EXECUTE format(
            'ALTER TABLE %I.%I DROP CONSTRAINT IF EXISTS %I',
            rec.schema_name,
            rec.table_name,
            rec.constraint_name
        );
    END LOOP;
END
$$;
