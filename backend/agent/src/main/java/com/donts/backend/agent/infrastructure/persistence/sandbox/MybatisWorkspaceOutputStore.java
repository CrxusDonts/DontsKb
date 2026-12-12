package com.donts.backend.agent.infrastructure.persistence.sandbox;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationReferenceRegistrar;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 任务工作区版本化产物的 MyBatis 持久适配，同事务维护不可变版本历史与会话引用索引。
 */
@Repository
public class MybatisWorkspaceOutputStore implements WorkspaceOutputStore {
  /** 工作区产物与版本历史 SQL 映射器。 */
  private final WorkspaceOutputMapper mapper;

  /** 同事务会话产物引用与短句柄登记器，仅无引用索引的纯单元测试构造可为空。 */
  private final ConversationReferenceRegistrar referenceRegistrar;

  /**
   * 生产装配构造器，同事务写入产物头行、不可变版本与会话引用索引。
   *
   * @param mapper 工作区产物 SQL 映射器
   * @param referenceRegistrar 会话引用登记器
   */
  @Autowired
  public MybatisWorkspaceOutputStore(
      WorkspaceOutputMapper mapper, ConversationReferenceRegistrar referenceRegistrar) {
    this.mapper = mapper;
    this.referenceRegistrar = referenceRegistrar;
  }

  /**
   * 仅单测隔离构造路径使用，跳过会话引用登记。
   *
   * @param mapper 工作区产物 SQL 映射器
   */
  public MybatisWorkspaceOutputStore(WorkspaceOutputMapper mapper) {
    this(mapper, null);
  }

  @Override
  public List<WorkspaceOutputView> list(String ownerId, String taskId, long goalRevision) {
    return List.copyOf(mapper.list(ownerId, taskId, goalRevision));
  }

  @Override
  public List<WorkspaceOutputView> publishedBefore(
      String ownerId, String taskId, long revision, List<String> paths) {
    return paths.isEmpty()
        ? List.of()
        : List.copyOf(mapper.publishedBefore(ownerId, taskId, revision, paths));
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
  @Transactional
  public WorkspaceOutputView upsert(
      String ownerId,
      String conversationId,
      String taskId,
      long goalRevision,
      String sandboxRunId,
      WorkspaceOutputView output) {
    // 1. 锁定同路径既有头行，校验同版本字节不可变与新版本严格按 +1 递增，替代原数据库版本触发器。
    WorkspaceOutputView existing =
        mapper.lockByPath(ownerId, taskId, goalRevision, output.relativePath());
    boolean recordVersion = shouldRecordVersion(existing, output);

    // 2. 原子写入工作区产物头行，并在新版本落库时同事务追加不可变版本历史。
    WorkspaceOutputView saved =
        Objects.requireNonNull(
            mapper.upsert(ownerId, conversationId, taskId, goalRevision, sandboxRunId, output),
            "工作区产物写入未返回记录");
    if (recordVersion) {
      mapper.insertVersion(ownerId, sandboxRunId, saved);
    }

    // 3. 同事务刷新会话产物引用索引并分配或保留单调短句柄，替代原数据库引用触发器。
    if (referenceRegistrar != null) {
      referenceRegistrar.upsertOutputReference(
          ownerId, conversationId, taskId, goalRevision, saved);
    }
    return saved;
  }

  private static boolean shouldRecordVersion(
      WorkspaceOutputView existing, WorkspaceOutputView incoming) {
    if (existing == null) {
      return true;
    }
    if (incoming.version() == existing.version()) {
      boolean sameContent =
          Objects.equals(incoming.assetId(), existing.assetId())
              && Objects.equals(incoming.sha256(), existing.sha256())
              && incoming.size() == existing.size()
              && Objects.equals(incoming.contentType(), existing.contentType());
      if (!sameContent) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      return false;
    }
    if (incoming.version() != existing.version() + 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    return true;
  }
}
