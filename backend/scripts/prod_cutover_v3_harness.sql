-- DontsKb Agent Harness v3 生产数据库原子切库脚本（2026-12-06）
--
-- 用途：
--   将运行 V1–V30 迁移链的生产 PostgreSQL 17 数据库原子切齐到归并后的全新 V1__initial_schema.sql 基线。
--
-- 执行前提（运维必检）：
--   1. 已停止后端应用容器（dontskb-java-backend-api-1）与全部写入任务；
--   2. 已完成全库冷备（pg_dump -Fc）并校验备份文件非空可读；
--   3. 已记录切库前保留表行数基线（knowledge_documents、captures、assets、agent_skills、agent_memories、agent_model_profiles 等）。
--
-- 数据保护底线：
--   - 100% 保留全部 40 张非 Agent 业务表（identity_*、knowledge_*、capture_*、publishing_*、asset_*、exchange_*、settings_*）；
--   - 100% 保留全部 25 张 Agent 配置、模型、技能、长期记忆与 MCP 表（含 agent_memories、agent_memory_operations、
--     agent_memory_settings、agent_memory_review_backfill、agent_model_*、agent_skills、agent_skill_preferences、
--     agent_tool_service_*、agent_execution_settings*、agent_approval_settings*、agent_mcp_connections/business_grants/oauth_states）；
--   - 仅移除 14 张废弃候选/作品/异步研究/旧 ASK/纠偏表，并清空历史 Agent 运行态与定时计划表；
--   - 严禁对 agent_conversations / agent_tasks / agent_conversation_messages 使用 TRUNCATE ... CASCADE
--     （PostgreSQL 中 TRUNCATE CASCADE 会沿外键级联清空 agent_memories）；改用无 CASCADE 的叶表 TRUNCATE + 解除外键后 DELETE。

BEGIN;

SET LOCAL lock_timeout = '30s';

-- ============================================================================
-- 1. 解除长期记忆与偏好观察中指向旧会话/旧任务/旧消息的可空外键（100% 保留 agent_memories 正文）
-- ============================================================================
UPDATE public.agent_memories
SET source_conversation_id = NULL,
    source_task_id = NULL
WHERE source_conversation_id IS NOT NULL
   OR source_task_id IS NOT NULL;

UPDATE public.agent_preference_observations
SET source_message_id = NULL
WHERE source_message_id IS NOT NULL;

-- ============================================================================
-- 2. 删除 14 张已废除的候选/作品/异步研究/旧 ASK/纠偏表（幂等）
-- ============================================================================
DROP TABLE IF EXISTS
    public.agent_document_candidate_versions,
    public.agent_document_candidates,
    public.agent_document_candidate_calls,
    public.agent_document_candidate_decisions,
    public.agent_document_repair_usage,
    public.agent_document_artifact_bindings,
    public.agent_document_artifacts,
    public.agent_document_artifact_usage,
    public.agent_model_references,
    public.agent_model_tool_calls,
    public.agent_tavily_research,
    public.agent_tool_asks,
    public.agent_correction_observations,
    public.agent_correction_progress
CASCADE;

-- ============================================================================
-- 3. 清空全部历史 Agent 运行态、定时计划与 AgentScope 会话断点表
-- ============================================================================
-- 3.1 无 CASCADE 批量清空 45 张运行态与定时计划子表/叶表（PostgreSQL 自身强制校验绝不波及任何保留表）
TRUNCATE TABLE
    public.agent_capture_grants,
    public.agent_conversation_compactions,
    public.agent_conversation_document_reads,
    public.agent_conversation_model_operations,
    public.agent_conversation_model_selections,
    public.agent_conversation_references,
    public.agent_delegated_task_steps,
    public.agent_delegated_tasks,
    public.agent_delegation_calls,
    public.agent_events,
    public.agent_execution_items,
    public.agent_execution_policies,
    public.agent_execution_results,
    public.agent_external_operations,
    public.agent_fork_messages,
    public.agent_mcp_calls,
    public.agent_model_private_context,
    public.agent_model_request_bindings,
    public.agent_model_reservations,
    public.agent_operations,
    public.agent_proposals,
    public.agent_runs,
    public.agent_sandbox_commands,
    public.agent_sandbox_runs,
    public.agent_schedule_calls,
    public.agent_schedule_occurrences,
    public.agent_schedules,
    public.agent_scope_session_state,
    public.agent_stream_batches,
    public.agent_stream_messages,
    public.agent_stream_segments,
    public.agent_task_actions,
    public.agent_task_capabilities,
    public.agent_task_context_snapshots,
    public.agent_task_deliveries,
    public.agent_task_material_reads,
    public.agent_task_materials,
    public.agent_task_mcp_business_access,
    public.agent_task_results,
    public.agent_task_sandbox,
    public.agent_task_tool_services,
    public.agent_tool_attempts,
    public.agent_workspace_checkpoints,
    public.agent_workspace_output_versions,
    public.agent_workspace_outputs;

-- 3.2 解除 agent_tasks 与 agent_conversation_messages 之间的循环与自引用外键
UPDATE public.agent_tasks
SET trigger_message_id = NULL,
    parent_task_id = NULL,
    rework_of_task_id = NULL
WHERE trigger_message_id IS NOT NULL
   OR parent_task_id IS NOT NULL
   OR rework_of_task_id IS NOT NULL;

UPDATE public.agent_conversation_messages
SET target_task_id = NULL,
    linked_task_id = NULL
WHERE target_task_id IS NOT NULL
   OR linked_task_id IS NOT NULL;

-- 3.3 使用 DELETE（而非 TRUNCATE CASCADE）清空 3 张父运行态表：
--   - agent_memories（可空外键已在第 1 步置 NULL）100% 完整保留；
--   - 绑定到历史消息/任务的临时队列 agent_memory_reviews（message_id PK ON DELETE CASCADE）
--     与尚未归并的临时观察 agent_preference_observations（task_id NOT NULL ON DELETE CASCADE）随之安全级联清理。
DELETE FROM public.agent_conversation_messages;
DELETE FROM public.agent_tasks;
DELETE FROM public.agent_conversations;

-- ============================================================================
-- 4. 对齐 Harness v3 新增列：agent_tasks.activated_skills（幂等）
-- ============================================================================
ALTER TABLE public.agent_tasks
    ADD COLUMN IF NOT EXISTS activated_skills jsonb DEFAULT '[]'::jsonb NOT NULL;

-- ============================================================================
-- 5. 为存量 Gemini 思考模型档案开启 reasoning_summary = true（镜像 ModelReasoningEffortPolicy 规则）
-- ============================================================================
WITH normalized AS (
    SELECT
        v.id,
        v.owner_id,
        regexp_replace(
            regexp_replace(
                regexp_replace(
                    regexp_replace(lower(btrim(v.model_name)), '^.*/', ''),
                    ':[a-z0-9_-]+$', ''
                ),
                '([0-9])-([0-9])', '\1.\2', 'g'
            ),
            '([0-9])-([0-9])', '\1.\2', 'g'
        ) AS dotted_model
    FROM public.agent_model_configuration_versions v
    JOIN public.agent_model_provider_versions pv
      ON pv.id = v.provider_version_id
     AND pv.owner_id = v.owner_id
    WHERE lower(btrim(pv.api_style)) = 'gemini'
      AND v.reasoning_summary IS DISTINCT FROM true
)
UPDATE public.agent_model_configuration_versions v
SET reasoning_summary = true
FROM normalized n
WHERE v.id = n.id
  AND v.owner_id = n.owner_id
  -- 排除专用模态与非思考 Gemini 模型（与 ModelReasoningEffortPolicy.isExcluded 一致）
  AND n.dotted_model NOT LIKE '%-image%'
  AND n.dotted_model NOT LIKE '%-tts%'
  AND n.dotted_model NOT LIKE '%-audio%'
  AND n.dotted_model NOT LIKE '%-live%'
  AND n.dotted_model NOT LIKE '%-realtime%'
  AND n.dotted_model NOT LIKE '%-transcribe%'
  AND n.dotted_model NOT LIKE '%-embed%'
  AND n.dotted_model NOT LIKE '%-moderation%'
  AND n.dotted_model NOT LIKE '%-vl-ocr%'
  AND n.dotted_model NOT LIKE '%nano-banana%'
  AND n.dotted_model NOT LIKE '%-instruct%'
  AND n.dotted_model NOT LIKE 'gemini-omni-%'
  AND n.dotted_model NOT LIKE 'gemini-1.%'
  AND n.dotted_model NOT LIKE 'gemini-2.0-%'
  -- 匹配 Gemini 支持思考的家族（与 ModelReasoningEffortPolicy.GEMINI_FAMILY_RULES 一致）
  AND (
      n.dotted_model ~ '^gemini-([4-9]($|[^0-9])|(neon|carbon|hydrogen)-latest($|[^a-z0-9]))'
      OR n.dotted_model ~ '^gemini-3($|[^0-9])'
      OR n.dotted_model LIKE 'gemini-flash-lite-latest%'
      OR n.dotted_model LIKE 'gemini-flash-latest%'
      OR n.dotted_model LIKE 'gemini-pro-latest%'
      OR n.dotted_model LIKE 'gemini-2.5-flash%'
      OR n.dotted_model LIKE 'gemini-2.5-pro%'
  );

-- ============================================================================
-- 6. 重置 flyway_schema_history 为新 V1__initial_schema.sql 精确 checksum 基线
-- ============================================================================
DELETE FROM public.flyway_schema_history;

INSERT INTO public.flyway_schema_history (
    installed_rank,
    version,
    description,
    type,
    script,
    checksum,
    installed_by,
    installed_on,
    execution_time,
    success
) VALUES (
    1,
    '1',
    'initial schema',
    'SQL',
    'V1__initial_schema.sql',
    885478206,
    current_user,
    now(),
    0,
    true
);

COMMIT;
