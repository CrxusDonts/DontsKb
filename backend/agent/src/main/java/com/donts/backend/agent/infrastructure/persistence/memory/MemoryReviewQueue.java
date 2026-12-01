package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.port.MemoryReviewSubmissions;
import com.donts.backend.identity.api.OwnerLockApi;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** 短事务入队、领取、核验与提交；外部推理期间不持有数据库行锁或账号锁。 */
@Repository
@RequiredArgsConstructor
public class MemoryReviewQueue implements MemoryReviewSubmissions {
  /** 来源、领取令牌与维护游标。 */
  private final MemoryReviewMapper mapper;

  /** 与用户记忆设置及前台偏好写入共用的账号锁。 */
  private final OwnerLockApi ownerLocks;

  @Override
  public void enqueue(String owner, String messageId) {
    mapper.enqueue(owner, messageId);
  }

  @Transactional
  public MemoryReviewClaim claim(long quietMillis) {
    mapper.recoverExpired();
    return mapper.claim(quietMillis);
  }

  @Transactional
  public MemoryReviewSource source(MemoryReviewClaim claim) {
    if (!mapper.lockClaim(claim)) {
      return null;
    }
    MemoryReviewSource current = mapper.source(claim);
    if (current == null) {
      mapper.finish(claim);
    }
    return current;
  }

  @Transactional
  public void complete(MemoryReviewClaim claim, MemoryReviewSource original, Runnable apply) {
    if (!ownerLocks.lockOwner("agent.memory", claim.ownerId()) || !mapper.lockClaim(claim)) {
      return;
    }
    // 开关、水位、引用关系、用户身份与原话均可能在推理期间变化。先占有有效令牌再应用结果。
    if (original.equals(mapper.source(claim))) {
      apply.run();
    }
    if (mapper.finish(claim) != 1) {
      throw new IllegalStateException("记忆回顾租约已过期");
    }
  }

  public void defer(MemoryReviewClaim claim, String reason) {
    mapper.defer(claim, reason);
  }

  @Transactional
  public void backfill() {
    MemoryReviewBackfill cursor = mapper.backfill();
    if (cursor == null) {
      return;
    }
    List<String> owners = mapper.nextOwners(cursor);
    for (String owner : owners) {
      mapper.backfillOwner(owner, cursor.cutoff());
    }
    mapper.advanceBackfill(
        owners.isEmpty() ? cursor.afterOwner() : owners.getLast(), owners.size() < 8);
  }

  public void prune() {
    mapper.recoverExpired();
    mapper.pruneReviews();
    mapper.pruneObservations();
  }
}
