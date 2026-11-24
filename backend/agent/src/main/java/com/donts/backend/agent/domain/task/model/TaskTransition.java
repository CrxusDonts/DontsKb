package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Builder;

/**
 * 任务聚合状态迁移的纯领域产出，指示应用与存储边界在同一事务内应执行的副作用与事件追加。
 *
 * @param next 迁移后的不可变任务聚合快照
 * @param invalidatePendingProposals 是否应作废当前任务的待审批提案
 * @param openNewBudgetEpoch 是否应为新预算周期冻结执行策略
 * @param closeActiveStream 是否应闭合当前目标修订尚未结束的流式消息
 * @param requeue 迁移提交后是否需要唤醒后台任务调度器重新领取
 * @param eventIntent 随状态更新同事务追加的会话事件意图
 */
@Builder(toBuilder = true)
public record TaskTransition(
    AgentTask next,
    boolean invalidatePendingProposals,
    boolean openNewBudgetEpoch,
    boolean closeActiveStream,
    boolean requeue,
    TaskEventIntent eventIntent) {
  public TaskTransition {
    if (next == null || eventIntent == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
