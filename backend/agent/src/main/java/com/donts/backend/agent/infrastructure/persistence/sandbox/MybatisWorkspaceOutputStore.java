package com.donts.backend.agent.infrastructure.persistence.sandbox;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/**
 * 任务工作区版本化产物的 MyBatis 持久适配。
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
  public Optional<WorkspaceOutputView> findById(String ownerId, String outputId) {
    return Optional.ofNullable(mapper.findById(ownerId, outputId));
  }

  @Override
  public Optional<WorkspaceOutputView> findById(String ownerId, String taskId, String outputId) {
    return Optional.ofNullable(mapper.findByTaskAndId(ownerId, taskId, outputId));
  }

  @Override
  public Optional<WorkspaceOutputView> findByVersion(
      String ownerId, String taskId, String outputId, int version) {
    return Optional.ofNullable(mapper.findByVersion(ownerId, taskId, outputId, version));
  }

  @Override
  public WorkspaceOutputView upsert(
      String ownerId,
      String conversationId,
      String taskId,
      long goalRevision,
      String sandboxRunId,
      WorkspaceOutputView output) {
    return Objects.requireNonNull(
        mapper.upsert(ownerId, conversationId, taskId, goalRevision, sandboxRunId, output),
        "工作区产物写入未返回记录");
  }
}
