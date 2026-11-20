package com.donts.backend.agent.infrastructure.persistence.sandbox;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/**
 * 任务工作区产物的 MyBatis 持久适配。
 */
@Repository
@RequiredArgsConstructor
public class MybatisWorkspaceOutputStore implements WorkspaceOutputStore {
  /** SQL 映射器。 */
  private final WorkspaceOutputMapper mapper;

  @Override
  public List<WorkspaceOutputView> list(String ownerId, String taskId, long goalRevision) {
    return List.copyOf(mapper.list(ownerId, taskId, goalRevision));
  }

  @Override
  public Optional<WorkspaceOutputView> findByPath(
      String ownerId, String taskId, long goalRevision, String relativePath) {
    return Optional.ofNullable(mapper.findByPath(ownerId, taskId, goalRevision, relativePath));
  }

  @Override
  public void upsert(
      String ownerId,
      String conversationId,
      String taskId,
      long goalRevision,
      String sandboxRunId,
      WorkspaceOutputView output) {
    mapper.upsert(
        output.id(),
        ownerId,
        conversationId,
        taskId,
        goalRevision,
        sandboxRunId,
        output.relativePath(),
        output.workspacePath(),
        output.role(),
        output.fileName(),
        output.contentType(),
        output.size(),
        output.sha256(),
        output.assetId(),
        output.sourceKind(),
        output.promotedCodeArtifactId(),
        output.createdAt(),
        output.updatedAt());
  }

  @Override
  public void markPromoted(
      String ownerId,
      String taskId,
      long goalRevision,
      List<String> relativePaths,
      String codeArtifactId) {
    if (relativePaths == null || relativePaths.isEmpty()) {
      return;
    }
    mapper.markPromoted(ownerId, taskId, goalRevision, relativePaths, codeArtifactId);
  }
}
