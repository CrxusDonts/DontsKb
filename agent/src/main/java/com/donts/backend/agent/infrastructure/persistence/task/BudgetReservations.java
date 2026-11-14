package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.*;
import lombok.RequiredArgsConstructor;

/**
 * 模型与工具预算预留的SQL协调；加入公开存储门面的原事务。
 */
@RequiredArgsConstructor
final class BudgetReservations {
  /**
   * 模型调用活动标签。
   */
  private static final String MODEL_ACTIVITY = "model";

  /**
   * 当前功能的持久化访问入口，参与调用方事务。
   */
  private final AgentMapper mapper;

  /**
   * 与业务修改共同提交的会话事件追加器。
   */
  private final ConversationEvents events;

  /**
   * 复用相同的会话锁、fencing和任务读取顺序。
   */
  private final TaskLifecycle lifecycle;

  public void reserveModel(ExecutionLease lease) {
    lifecycle.assertFence(lease);
    if (mapper.reserve(lease.runId()) != 1) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
    mapper.beginMessage(lease.taskId());
    mapper.activity(lease.taskId(), MODEL_ACTIVITY);
    TaskRow row = lifecycle.requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ConversationEventKind.ACTIVITY, new EventPayload(row.view(), null, null));
  }

  public void reserveTool(ExecutionLease lease, String tool) {
    lifecycle.assertFence(lease);
    if (mapper.reserveTool(lease.runId()) != 1) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
    mapper.activity(lease.taskId(), tool);
    TaskRow row = lifecycle.requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ConversationEventKind.ACTIVITY, new EventPayload(row.view(), null, null));
  }
}
