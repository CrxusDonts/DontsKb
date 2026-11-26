package com.donts.backend.agent.infrastructure.persistence.sandbox;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Select;

/**
 * 任务工作区自动采集与主动发布版本化产物 SQL 映射。
 */
@Mapper
public interface WorkspaceOutputMapper {
  /** 统一投影列清单，与 WorkspaceOutputView 构造参数顺序严格一致。 */
  String COLUMNS =
      "id, relative_path, workspace_path, file_name, role, content_type, size, sha256, asset_id, source_kind, version, parent_output_id, created_at, updated_at";

  @Select(
      "SELECT "
          + COLUMNS
          + " FROM agent_workspace_outputs "
          + "WHERE owner_id=#{ownerId} AND task_id=#{taskId} AND goal_revision=#{goalRevision} "
          + "ORDER BY CASE WHEN role='output' THEN 0 ELSE 1 END, updated_at DESC, relative_path ASC")
  List<WorkspaceOutputView> list(String ownerId, String taskId, long goalRevision);

  @Select(
      "SELECT "
          + COLUMNS
          + " FROM agent_workspace_outputs "
          + "WHERE owner_id=#{ownerId} AND task_id=#{taskId} AND goal_revision=#{goalRevision} AND relative_path=#{relativePath}")
  WorkspaceOutputView findByPath(
      String ownerId, String taskId, long goalRevision, String relativePath);

  @Select(
      "SELECT "
          + COLUMNS
          + " FROM agent_workspace_outputs "
          + "WHERE owner_id=#{ownerId} AND id=#{outputId}")
  WorkspaceOutputView findById(String ownerId, String outputId);

  @Select(
      "SELECT "
          + COLUMNS
          + " FROM agent_workspace_outputs "
          + "WHERE owner_id=#{ownerId} AND task_id=#{taskId} AND id=#{outputId}")
  WorkspaceOutputView findByTaskAndId(String ownerId, String taskId, String outputId);

  @Select(
      """
      SELECT v.output_id AS id, v.relative_path, v.workspace_path, v.file_name, v.role, v.content_type,
        v.size, v.sha256, v.asset_id, v.source_kind, v.version, v.parent_output_id, v.created_at, v.updated_at
      FROM agent_workspace_output_versions v
      JOIN agent_workspace_outputs h ON h.id = v.output_id AND h.owner_id = v.owner_id
      WHERE h.owner_id = #{ownerId} AND h.task_id = #{taskId} AND h.id = #{outputId}
        AND v.version = #{version}
      """)
  WorkspaceOutputView findByVersion(String ownerId, String taskId, String outputId, int version);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      affectData = true,
      value =
          """
          INSERT INTO agent_workspace_outputs AS head (
            id, owner_id, conversation_id, task_id, goal_revision, sandbox_run_id,
            relative_path, workspace_path, role, file_name, content_type, size, sha256, asset_id,
            source_kind, version, parent_output_id, created_at, updated_at
          ) VALUES (
            #{output.id}, #{ownerId}, #{conversationId}, #{taskId}, #{goalRevision}, #{sandboxRunId},
            #{output.relativePath}, #{output.workspacePath}, #{output.role}, #{output.fileName},
            #{output.contentType}, #{output.size}, #{output.sha256}, #{output.assetId},
            #{output.sourceKind}, #{output.version}, #{output.parentOutputId}, #{output.createdAt},
            #{output.updatedAt}
          ) ON CONFLICT (task_id, goal_revision, relative_path) DO UPDATE SET
            sandbox_run_id = EXCLUDED.sandbox_run_id,
            role = CASE WHEN head.source_kind = 'explicit' AND EXCLUDED.source_kind = 'auto_scan'
              THEN head.role ELSE EXCLUDED.role END,
            file_name = EXCLUDED.file_name,
            content_type = EXCLUDED.content_type,
            size = EXCLUDED.size,
            sha256 = EXCLUDED.sha256,
            asset_id = EXCLUDED.asset_id,
            source_kind = CASE WHEN head.source_kind = 'explicit' THEN 'explicit'
              ELSE EXCLUDED.source_kind END,
            version = EXCLUDED.version,
            parent_output_id = COALESCE(EXCLUDED.parent_output_id, head.parent_output_id),
            updated_at = EXCLUDED.updated_at
          WHERE head.owner_id = EXCLUDED.owner_id
          RETURNING
          """
              + COLUMNS)
  WorkspaceOutputView upsert(
      String ownerId,
      String conversationId,
      String taskId,
      long goalRevision,
      String sandboxRunId,
      WorkspaceOutputView output);
}
