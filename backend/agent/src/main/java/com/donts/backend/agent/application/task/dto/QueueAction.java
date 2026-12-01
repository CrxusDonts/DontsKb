package com.donts.backend.agent.application.task.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.UUID;

/**
 * 对仍在首次等待的任务执行原子撤回或补充操作。
 *
 * @param operationId 客户端提供的 UUID 幂等标识
 * @param goalRevision 源任务的目标修订
 * @param action 撤回或补充的稳定编码
 * @param targetTaskId 补充的目标任务标识，仅补充时提供
 * @param targetGoalRevision 补充的目标任务修订，仅补充时提供
 */
public record QueueAction(
    String operationId,
    long goalRevision,
    String action,
    String targetTaskId,
    Long targetGoalRevision) {
  public QueueAction {
    operationId = uuid(operationId);
    if (goalRevision < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if ("apply".equals(action)) {
      targetTaskId = uuid(targetTaskId);
      if (targetGoalRevision == null || targetGoalRevision < 1) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    } else if (!"withdraw".equals(action) || targetTaskId != null || targetGoalRevision != null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public boolean appliesToRunningTask() {
    return "apply".equals(action);
  }

  private static String uuid(String value) {
    try {
      String normalized = UUID.fromString(value).toString();
      if (!normalized.equalsIgnoreCase(value)) {
        throw new IllegalArgumentException();
      }
      return normalized;
    } catch (RuntimeException error) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
