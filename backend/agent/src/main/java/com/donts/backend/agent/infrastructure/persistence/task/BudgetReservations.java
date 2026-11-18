package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.*;
import java.util.function.Function;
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

  /** 顺序闭合先前模型消息。 */
  private final StreamMessages streamMessages;

  /** 结合临时对象维护边界投影任务视图的映射器。 */
  private final Function<TaskRow, TaskView> taskViews;

  private void incrementModel(ExecutionLease lease) {
    lifecycle.assertFence(lease);
    if (mapper.reserve(lease.runId()) != 1) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
    streamMessages.close(lease);
    mapper.activity(lease.taskId(), MODEL_ACTIVITY);
    TaskRow row = lifecycle.requireTask(lease.ownerId(), lease.taskId());
    events.append(
        row, ConversationEventKind.ACTIVITY, new EventPayload(taskViews.apply(row), null, null));
  }

  public void reserveModel(ExecutionLease lease, String operation, int output) {
    lifecycle.assertFence(lease);
    try {
      UUID.fromString(operation);
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (output < 1 || lease.policy() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ModelReservationRow existing = mapper.modelReservation(operation);
    if (existing != null) {
      if (!existing.ownerId().equals(lease.ownerId())
          || !existing.taskId().equals(lease.taskId())
          || !existing.runId().equals(lease.runId())
          || existing.reservedOutput() != output) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return;
    }
    int epoch = lease.policy().budgetEpoch();
    if (mapper.outputUsed(lease.taskId(), epoch) + output
        > lease.policy().limits().outputTokens()) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
    incrementModel(lease);
    mapper.modelReservationInsert(lease, operation, epoch, output);
  }

  public void settleModel(
      ExecutionLease lease, String operation, int input, int output, int cached) {
    lifecycle.assertFence(lease);
    if (input < 0 || output < 0 || cached < 0 || cached > input) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (mapper.settleModel(lease, operation, input, output, cached) == 1) {
      return;
    }
    ModelReservationRow row = mapper.modelReservation(operation);
    if (row == null
        || !row.ownerId().equals(lease.ownerId())
        || !row.taskId().equals(lease.taskId())
        || !row.runId().equals(lease.runId())
        || !row.settled()
        || row.chargedOutput() != output
        || !Objects.equals(row.inputTokens(), input)
        || !Objects.equals(row.cachedTokens(), cached)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  public void reserveTool(
      ExecutionLease lease,
      String tool,
      String call,
      String hash,
      boolean ask,
      boolean trustedRecovery) {
    lifecycle.assertFence(lease);
    if (tool == null
        || tool.isBlank()
        || tool.length() > 200
        || call == null
        || call.isBlank()
        || call.length() > 200
        || hash == null
        || !hash.matches("[0-9a-f]{64}")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    boolean charge = true;
    ToolAskRow previous = mapper.toolAsk(lease, call);
    if (previous != null
        && (!previous.ownerId().equals(lease.ownerId())
            || !previous.toolName().equals(tool)
            || !previous.inputHash().equals(hash))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (ask) {
      if (previous == null) {
        mapper.insertToolAsk(lease, call, tool, hash);
      } else {
        if (!previous.ownerId().equals(lease.ownerId())
            || !previous.toolName().equals(tool)
            || !previous.inputHash().equals(hash)) {
          throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
        }
        charge = !(trustedRecovery && mapper.resolvedAsk(lease, call));
      }
    }
    if (charge) {
      incrementTool(lease, tool);
    }
    mapper.insertToolAttempt(lease, UUID.randomUUID().toString(), call, tool, hash, charge);
  }

  private void incrementTool(ExecutionLease lease, String tool) {
    lifecycle.assertFence(lease);
    if (mapper.reserveTool(lease.runId()) != 1) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
    mapper.activity(lease.taskId(), tool);
    TaskRow row = lifecycle.requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ConversationEventKind.ACTIVITY, new EventPayload(row.view(), null, null));
  }
}
