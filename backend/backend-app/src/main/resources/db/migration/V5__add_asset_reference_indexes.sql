-- 为 CrossModuleAssetReferenceMapper 扫描的 10 张缺少 asset_id/cover_asset_id 前导索引的表补齐查询索引。
-- 其余 2 张表（agent_skills、agent_workspace_output_versions）已在 V1 基线中具备前导索引。
-- 仅创建查询索引，严禁新增外键、CHECK 约束、触发器、函数或视图。

CREATE INDEX IF NOT EXISTS idx_agent_proposals_asset_id
    ON public.agent_proposals (asset_id)
    WHERE asset_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_agent_task_materials_asset_id
    ON public.agent_task_materials (asset_id)
    WHERE asset_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_agent_workspace_outputs_asset_owner
    ON public.agent_workspace_outputs (asset_id, owner_id);

CREATE INDEX IF NOT EXISTS idx_capture_assets_asset_owner
    ON public.capture_assets (asset_id, owner_id);

CREATE INDEX IF NOT EXISTS idx_capture_snapshots_cover_asset_owner
    ON public.capture_snapshots (cover_asset_id, owner_id)
    WHERE cover_asset_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_knowledge_document_attachments_asset_owner
    ON public.knowledge_document_attachments (asset_id, owner_id);

CREATE INDEX IF NOT EXISTS idx_knowledge_document_content_assets_asset_owner
    ON public.knowledge_document_content_assets (asset_id, owner_id);

CREATE INDEX IF NOT EXISTS idx_knowledge_document_version_assets_asset_owner
    ON public.knowledge_document_version_assets (asset_id, owner_id);

CREATE INDEX IF NOT EXISTS idx_publishing_preview_assets_asset_owner
    ON public.publishing_preview_assets (asset_id, owner_id);

CREATE INDEX IF NOT EXISTS idx_publishing_version_assets_asset_owner
    ON public.publishing_version_assets (asset_id, owner_id);
