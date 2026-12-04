-- 1. 移除指向历史旧表的残留外键并下线已废弃的 5 张历史表
ALTER TABLE public.agent_model_configuration_versions
    DROP CONSTRAINT IF EXISTS agent_model_configuration_versions_id_fkey;

ALTER TABLE public.agent_tasks
    DROP CONSTRAINT IF EXISTS agent_tasks_model_id_fkey;

DROP TABLE IF EXISTS
    public.configured_models,
    public.model_connections,
    public.agent_model_settings,
    public.agent_task_mcp_tools,
    public.agent_mcp_grants;

-- 2. 将模型配置与执行策略快照中缺失或为 legacy 的 outputCapSource 统一收口为 explicit
UPDATE public.agent_model_profile_versions
SET options = jsonb_set(options, '{outputCapSource}', '"explicit"'::jsonb, true)
WHERE options->>'outputCapSource' IS NULL
   OR options->>'outputCapSource' = 'legacy';

UPDATE public.agent_model_profile_operations
SET receipt = jsonb_set(receipt, '{result,options,outputCapSource}', '"explicit"'::jsonb, true)
WHERE jsonb_typeof(receipt->'result'->'options') = 'object'
  AND (receipt->'result'->'options'->>'outputCapSource' IS NULL
       OR receipt->'result'->'options'->>'outputCapSource' = 'legacy');

UPDATE public.agent_execution_policies
SET snapshot = jsonb_set(snapshot, '{initialOptions,outputCapSource}', '"explicit"'::jsonb, true)
WHERE jsonb_typeof(snapshot->'initialOptions') = 'object'
  AND (snapshot->'initialOptions'->>'outputCapSource' IS NULL
       OR snapshot->'initialOptions'->>'outputCapSource' = 'legacy');

-- 3. 订正 V17 之前无摘要依据的链接收集记录，消除运行期降级伪装
UPDATE public.capture_enrichments ce
SET status = 'skipped',
    summary = NULL,
    image_caption = NULL,
    model_name = NULL,
    error_code = 'insufficient_material'
FROM public.captures c
WHERE c.id = ce.capture_id
  AND c.owner_id = ce.owner_id
  AND c.kind = 'link'
  AND ce.status = 'ready'
  AND ce.basis IS NULL;

-- 4. 清理超过保留窗口的无分块摘要远端执行结果并强制约束
DELETE FROM public.agent_execution_results
WHERE temporary_id IS NOT NULL
  AND chunk_hashes IS NULL;

ALTER TABLE public.agent_execution_results
    ADD CONSTRAINT agent_execution_results_chunk_hashes_check
    CHECK (temporary_id IS NULL OR chunk_hashes IS NOT NULL);
