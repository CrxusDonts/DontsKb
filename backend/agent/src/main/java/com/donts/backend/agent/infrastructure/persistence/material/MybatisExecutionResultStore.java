package com.donts.backend.agent.infrastructure.persistence.material;

import com.donts.backend.agent.application.material.dto.StoredExecutionResult;
import com.donts.backend.agent.application.material.port.ExecutionResultStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.time.Clock;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 在会话和运行租约围栏内访问不可变只读执行结果记录。
 */
@Repository
@RequiredArgsConstructor
public class MybatisExecutionResultStore implements ExecutionResultStore {
  /** 执行结果表专属 Mapper。 */
  private final ExecutionResultMapper mapper;

  /** 会话锁与运行租约围栏端口。 */
  private final TaskFence taskFence;

  /** 设备会话撤销状态权威查询入口。 */
  private final ExecutionIdentity identity;

  /** 有效期校验使用的可信时钟。 */
  private final Clock clock;

  private void assertFencedSession(RunLease lease) {
    // 1. 先取得会话锁并校验当前运行租约与目标修订仍有效。
    taskFence.assertActive(lease);
    // 2. 复查发起任务的设备会话是否被撤销，避免失权设备继续读写结果。
    ExecutionIdentity.SessionReference session =
        new ExecutionIdentity.SessionReference(lease.ownerId(), lease.sessionDigest());
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  }

  @Override
  @Transactional
  public Optional<StoredExecutionResult> byCall(RunLease lease, String callId) {
    assertFencedSession(lease);
    return Optional.ofNullable(mapper.byCall(lease, callId));
  }

  @Override
  @Transactional
  public Optional<StoredExecutionResult> find(RunLease lease, String ref) {
    assertFencedSession(lease);
    return Optional.ofNullable(mapper.find(lease, ref));
  }

  @Override
  @Transactional
  public StoredExecutionResult initializeChunkHashes(
      RunLease lease, StoredExecutionResult result, String hashes) {
    assertFencedSession(lease);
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
  public StoredExecutionResult insert(RunLease lease, StoredExecutionResult result) {
    assertFencedSession(lease);
    StoredExecutionResult existing = mapper.byCall(lease, result.callId());
    if (existing != null) {
      return existing;
    }
    mapper.insert(result);
    return result;
  }
}
