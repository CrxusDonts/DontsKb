package com.donts.backend.agent.application.sandbox.port;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import java.util.List;
import java.util.Optional;

/**
 * 任务工作区自动采集与主动发布产物的持久化存储边界。
 */
public interface WorkspaceOutputStore {
  List<WorkspaceOutputView> list(String ownerId, String taskId, long goalRevision);

  Optional<WorkspaceOutputView> findByPath(
      String ownerId, String taskId, long goalRevision, String relativePath);

  void upsert(
      String ownerId,
      String conversationId,
      String taskId,
      long goalRevision,
      String sandboxRunId,
      WorkspaceOutputView output);

  void markPromoted(
      String ownerId,
      String taskId,
      long goalRevision,
      List<String> relativePaths,
      String codeArtifactId);
}
