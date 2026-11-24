package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 指向会话内特定任务及其目标修订的引用。
 *
 * @param taskId 任务稳定标识
 * @param goalRevision 任务目标修订号
 */
public record TaskRef(String taskId, long goalRevision) implements WorkRef {
  public TaskRef {
    if (taskId == null || taskId.isBlank() || goalRevision < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    taskId = taskId.strip();
  }

  @Override
  public String refType() {
    return WorkRefType.TASK.getCode();
  }

  @Override
  public String objectKey() {
    return taskId + ":r" + goalRevision;
  }

  @Override
  public WorkRefType type() {
    return WorkRefType.TASK;
  }
}
