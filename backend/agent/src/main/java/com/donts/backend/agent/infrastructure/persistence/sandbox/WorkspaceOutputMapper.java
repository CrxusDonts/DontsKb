package com.donts.backend.agent.infrastructure.persistence.sandbox;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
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
      "<script>SELECT DISTINCT ON (relative_path) "
          + COLUMNS
          + " FROM agent_workspace_outputs WHERE owner_id=#{ownerId} AND task_id=#{taskId}"
          + " AND goal_revision &lt; #{revision} AND source_kind='explicit' AND relative_path IN "
          + "<foreach collection='paths' item='path' open='(' separator=',' close=')'>#{path}</foreach>"
          + " ORDER BY relative_path, goal_revision DESC, version DESC</script>")
  List<WorkspaceOutputView> publishedBefore(
      String ownerId, String taskId, long revision, List<String> paths);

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

  /**
   * 锁定并读取同任务目标修订与相对路径下的当前产物头行，供应用层核对版本单调递增与同版本内容不可变。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @param relativePath 相对工作区路径
   * @return 既有产物头行，不存在时返回空
   */
  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "SELECT "
          + COLUMNS
          + " FROM agent_workspace_outputs "
          + "WHERE owner_id=#{ownerId} AND task_id=#{taskId} AND goal_revision=#{goalRevision} "
          + "AND relative_path=#{relativePath} FOR UPDATE")
  WorkspaceOutputView lockByPath(
      @Param("ownerId") String ownerId,
      @Param("taskId") String taskId,
      @Param("goalRevision") long goalRevision,
      @Param("relativePath") String relativePath);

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

  /**
   * 写入工作区产物的不可变历史版本记录（同产物同版本已存在时幂等跳过）。
   *
   * @param ownerId 可信账号标识
   * @param sandboxRunId 产生该版本的沙箱运行标识，可为空
   * @param output 已提交的工作区产物视图
   */
  @Insert(
      """
      INSERT INTO agent_workspace_output_versions (
        output_id, owner_id, version, sandbox_run_id, relative_path, workspace_path, role,
        file_name, content_type, size, sha256, asset_id, source_kind, parent_output_id,
        created_at, updated_at
      ) VALUES (
        #{output.id}, #{ownerId}, #{output.version}, #{sandboxRunId}, #{output.relativePath},
        #{output.workspacePath}, #{output.role}, #{output.fileName}, #{output.contentType},
        #{output.size}, #{output.sha256}, #{output.assetId}, #{output.sourceKind},
        #{output.parentOutputId}, #{output.createdAt}, #{output.updatedAt}
      ) ON CONFLICT (output_id, version) DO NOTHING
      """)
  void insertVersion(
      @Param("ownerId") String ownerId,
      @Param("sandboxRunId") String sandboxRunId,
      @Param("output") WorkspaceOutputView output);
}
