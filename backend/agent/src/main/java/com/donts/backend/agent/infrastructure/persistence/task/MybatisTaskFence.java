package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.function.Supplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 持久化租约围栏实现；统一强制“先锁会话、再校验运行租约和目标修订”的并发隔离顺序。
 */
@Repository
@RequiredArgsConstructor
public class MybatisTaskFence implements TaskFence {
  /** 会话行级悲观锁查询入口。 */
  private final ConversationMapper conversations;

  /** 任务与运行租约状态校验入口。 */
  private final TaskMapper tasks;

  @Override
  @Transactional
  public <T> T fenced(RunLease lease, Supplier<T> work) {
    // 会话锁与租约围栏持续覆盖整个回调，避免失租后产生部分写入。
    assertActive(lease);
    return work.get();
  }

  @Override
  @Transactional
  public void assertActive(RunLease lease) {
    // 1. 先按归属锁定所属会话，保证全系统写路径锁序一致（会话 -> 任务/运行）。
    if (lease == null
        || conversations.lockConversation(lease.ownerId(), lease.conversationId()) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    // 2. 核对当前运行状态、隔离令牌与目标修订，拒绝过期租约或已被引导的旧修订写入。
    String status = tasks.fenceStatus(lease.runId(), lease.fencing());
    TaskRow task = tasks.task(lease.ownerId(), lease.taskId());
    if (!TaskStatus.RUNNING.getCode().equals(status)
        || task == null
        || task.getGoalRevision() != lease.goalRevision()) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
  }
}
