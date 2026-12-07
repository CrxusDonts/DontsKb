package com.donts.backend.application.asset;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** 跨模块附件引用存在性查询 Mapper（替代原指向 {@code public.assets} 的外键保护）。 */
@Mapper
public interface CrossModuleAssetReferenceMapper {
  /**
   * 检查指定附件是否仍被任意业务模块的记录引用。
   *
   * @param ownerId 所属账号标识
   * @param assetId 附件标识
   * @return 仍存在引用时返回 {@code true}
   */
  @Select(
      """
      SELECT (
        EXISTS (SELECT 1 FROM public.agent_proposals WHERE asset_id = #{assetId})
        OR EXISTS (
          SELECT 1 FROM public.agent_skills
          WHERE owner_id = #{ownerId} AND bundle_asset_id = #{assetId}
        )
        OR EXISTS (SELECT 1 FROM public.agent_task_materials WHERE asset_id = #{assetId})
        OR EXISTS (
          SELECT 1 FROM public.agent_workspace_output_versions
          WHERE owner_id = #{ownerId} AND asset_id = #{assetId}
        )
        OR EXISTS (
          SELECT 1 FROM public.agent_workspace_outputs
          WHERE owner_id = #{ownerId} AND asset_id = #{assetId}
        )
        OR EXISTS (
          SELECT 1 FROM public.capture_assets
          WHERE owner_id = #{ownerId} AND asset_id = #{assetId}
        )
        OR EXISTS (
          SELECT 1 FROM public.capture_snapshots
          WHERE owner_id = #{ownerId} AND cover_asset_id = #{assetId}
        )
        OR EXISTS (
          SELECT 1 FROM public.knowledge_document_attachments
          WHERE owner_id = #{ownerId} AND asset_id = #{assetId}
        )
        OR EXISTS (
          SELECT 1 FROM public.knowledge_document_content_assets
          WHERE owner_id = #{ownerId} AND asset_id = #{assetId}
        )
        OR EXISTS (
          SELECT 1 FROM public.knowledge_document_version_assets
          WHERE owner_id = #{ownerId} AND asset_id = #{assetId}
        )
        OR EXISTS (
          SELECT 1 FROM public.publishing_preview_assets
          WHERE owner_id = #{ownerId} AND asset_id = #{assetId}
        )
        OR EXISTS (
          SELECT 1 FROM public.publishing_version_assets
          WHERE owner_id = #{ownerId} AND asset_id = #{assetId}
        )
      )
      """)
  boolean isReferenced(@Param("ownerId") String ownerId, @Param("assetId") String assetId);
}
