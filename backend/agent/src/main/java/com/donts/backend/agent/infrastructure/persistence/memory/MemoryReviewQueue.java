package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.port.MemoryReviewSubmissions;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.identity.api.OwnerLockApi;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** 短事务入队、领取、核验与提交；外部推理期间不持有数据库行锁或账号锁。 */
@Repository
public class MemoryReviewQueue implements MemoryReviewSubmissions {
  /** 跨模块账号串行化咨询锁作用域。 */
  private static final String LOCK_SCOPE = "agent.memory";

  /** 来源、领取令牌与维护游标。 */
  private final MemoryReviewMapper mapper;

  /** 与用户记忆设置及前台偏好写入共用的账号锁。 */
  private final OwnerLockApi ownerLocks;

  /** 可选注入的会话 Mapper，用于在提交后台回顾前按统一锁顺序先锁会话行再锁账号锁。 */
  private final ConversationMapper conversations;

  /** Spring 自动装配构造器。 */
  @Autowired
  public MemoryReviewQueue(
      MemoryReviewMapper mapper,
      OwnerLockApi ownerLocks,
      ObjectProvider<ConversationMapper> conversationsProvider) {
    this(
        mapper,
        ownerLocks,
        conversationsProvider == null ? null : conversationsProvider.getIfAvailable());
  }

  /** 兼容既有测试的二参数构造器。 */
  public MemoryReviewQueue(MemoryReviewMapper mapper, OwnerLockApi ownerLocks) {
    this(mapper, ownerLocks, (ConversationMapper) null);
  }

  MemoryReviewQueue(
      MemoryReviewMapper mapper, OwnerLockApi ownerLocks, ConversationMapper conversations) {
    this.mapper = mapper;
    this.ownerLocks = ownerLocks;
    this.conversations = conversations;
  }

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
    if (current == null
        || (current.taskId() != null
            && mapper.taskAlreadyMutatedMemory(current.ownerId(), current.taskId()))) {
      mapper.finish(claim);
      return null;
    }
    return current;
  }

  @Transactional
  public void complete(MemoryReviewClaim claim, MemoryReviewSource original, Runnable apply) {
    if (conversations != null && original != null && original.conversationId() != null) {
      conversations.lockConversation(claim.ownerId(), original.conversationId());
    }
    if (!ownerLocks.lockOwner(LOCK_SCOPE, claim.ownerId()) || !mapper.lockClaim(claim)) {
      return;
    }
    // 开关、水位、引用关系、用户身份、前台工具写状态与原话均可能在推理期间变化。先占有有效令牌再应用结果。
    boolean foregroundMutated =
        original != null
            && original.taskId() != null
            && mapper.taskAlreadyMutatedMemory(original.ownerId(), original.taskId());
    if (!foregroundMutated && original != null && original.equals(mapper.source(claim))) {
      apply.run();
    }
    if (mapper.finish(claim) != 1) {
      throw new IllegalStateException("记忆回顾租约已过期");
    }
  }

  public void defer(MemoryReviewClaim claim, String reason) {
    mapper.defer(claim, reason);
  }

  public void prune() {
    mapper.recoverExpired();
    mapper.pruneReviews();
    mapper.pruneObservations();
  }
}
