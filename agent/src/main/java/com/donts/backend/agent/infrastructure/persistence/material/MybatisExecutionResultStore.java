package com.donts.backend.agent.infrastructure.persistence.material;

import com.donts.backend.agent.application.material.dto.StoredExecutionResult;
import com.donts.backend.agent.application.material.port.ExecutionResultStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskExecutionStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** 在会话和租约围栏内访问不可变结果记录。 */
@Repository
@RequiredArgsConstructor
public class MybatisExecutionResultStore implements ExecutionResultStore {
  /** 结果 SQL。 */
  private final ExecutionResultMapper mapper;

  /** 任务租约围栏。 */
  private final TaskExecutionStore tasks;

  /** 设备撤销状态。 */
  private final ExecutionIdentity identity;

  /** 有效期使用可信时钟。 */
  private final java.time.Clock clock;

  private void fence(ExecutionLease lease) {
    tasks.remaining(lease);
    ExecutionIdentity.SessionReference session =
        new ExecutionIdentity.SessionReference(lease.ownerId(), lease.sessionDigest());
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  }

  @Override
  @Transactional
  public Optional<StoredExecutionResult> byCall(ExecutionLease lease, String callId) {
    fence(lease);
    return Optional.ofNullable(mapper.byCall(lease, callId));
  }

  @Override
  @Transactional
  public Optional<StoredExecutionResult> find(ExecutionLease lease, String ref) {
    fence(lease);
    return Optional.ofNullable(mapper.find(lease, ref));
  }

  @Override
  @Transactional
  public StoredExecutionResult initializeChunkHashes(
      ExecutionLease lease, StoredExecutionResult result, String hashes) {
    fence(lease);
    mapper.initializeChunkHashes(lease, result, hashes);
    StoredExecutionResult saved = mapper.find(lease, result.ref());
    if (saved == null
        || !result.sha256().equals(saved.sha256())
        || result.byteLength() != saved.byteLength()
        || !hashes.equals(saved.chunkHashes())
        || !saved.expiresAt().isAfter(clock.instant())) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return saved;
  }

  @Override
  @Transactional
  public StoredExecutionResult insert(ExecutionLease lease, StoredExecutionResult result) {
    fence(lease);
    StoredExecutionResult existing = mapper.byCall(lease, result.callId());
    if (existing != null) {
      return existing;
    }
    mapper.insert(result);
    return result;
  }
}
