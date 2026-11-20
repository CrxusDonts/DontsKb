package com.donts.backend.agent.infrastructure.persistence.sandbox;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 任务工作区自动采集与主动发布产物 SQL 映射。
 */
@Mapper
public interface WorkspaceOutputMapper {
  @Select(
      "SELECT id, relative_path, workspace_path, file_name, role, content_type, size, sha256, asset_id, source_kind, promoted_code_artifact_id, created_at, updated_at "
          + "FROM agent_workspace_outputs "
          + "WHERE owner_id=#{ownerId} AND task_id=#{taskId} AND goal_revision=#{goalRevision} "
          + "ORDER BY CASE WHEN role='output' THEN 0 ELSE 1 END, updated_at DESC, relative_path ASC")
  List<WorkspaceOutputView> list(String ownerId, String taskId, long goalRevision);

  @Select(
      "SELECT id, relative_path, workspace_path, file_name, role, content_type, size, sha256, asset_id, source_kind, promoted_code_artifact_id, created_at, updated_at "
          + "FROM agent_workspace_outputs "
          + "WHERE owner_id=#{ownerId} AND task_id=#{taskId} AND goal_revision=#{goalRevision} AND relative_path=#{relativePath}")
  WorkspaceOutputView findByPath(
      String ownerId, String taskId, long goalRevision, String relativePath);

  @Insert(
      "INSERT INTO agent_workspace_outputs("
          + "id, owner_id, conversation_id, task_id, goal_revision, sandbox_run_id, "
          + "relative_path, workspace_path, role, file_name, content_type, size, sha256, asset_id, source_kind, promoted_code_artifact_id, created_at, updated_at"
          + ") VALUES("
          + "#{id}, #{ownerId}, #{conversationId}, #{taskId}, #{goalRevision}, #{sandboxRunId}, "
          + "#{relativePath}, #{workspacePath}, #{role}, #{fileName}, #{contentType}, #{size}, #{sha256}, #{assetId}, #{sourceKind}, #{promotedCodeArtifactId}, #{createdAt}, #{updatedAt}"
          + ") ON CONFLICT (task_id, goal_revision, relative_path) DO UPDATE SET "
          + "sandbox_run_id=EXCLUDED.sandbox_run_id, "
          + "role=CASE WHEN agent_workspace_outputs.source_kind='explicit' AND EXCLUDED.source_kind='auto_scan' THEN agent_workspace_outputs.role ELSE EXCLUDED.role END, "
          + "file_name=EXCLUDED.file_name, "
          + "content_type=EXCLUDED.content_type, "
          + "size=EXCLUDED.size, "
          + "sha256=EXCLUDED.sha256, "
          + "asset_id=EXCLUDED.asset_id, "
          + "source_kind=CASE WHEN agent_workspace_outputs.source_kind='explicit' THEN 'explicit' ELSE EXCLUDED.source_kind END, "
          + "updated_at=EXCLUDED.updated_at "
          + "WHERE agent_workspace_outputs.owner_id=EXCLUDED.owner_id")
  void upsert(
      String id,
      String ownerId,
      String conversationId,
      String taskId,
      long goalRevision,
      String sandboxRunId,
      String relativePath,
      String workspacePath,
      String role,
      String fileName,
      String contentType,
      long size,
      String sha256,
      String assetId,
      String sourceKind,
      String promotedCodeArtifactId,
      Instant createdAt,
      Instant updatedAt);

  @Update(
      "<script>"
          + "UPDATE agent_workspace_outputs SET promoted_code_artifact_id=#{codeArtifactId}, updated_at=now() "
          + "WHERE owner_id=#{ownerId} AND task_id=#{taskId} AND goal_revision=#{goalRevision} "
          + "AND relative_path IN "
          + "<foreach item='path' collection='paths' open='(' separator=',' close=')'>#{path}</foreach>"
          + "</script>")
  void markPromoted(
      @Param("ownerId") String ownerId,
      @Param("taskId") String taskId,
      @Param("goalRevision") long goalRevision,
      @Param("paths") List<String> paths,
      @Param("codeArtifactId") String codeArtifactId);
}
