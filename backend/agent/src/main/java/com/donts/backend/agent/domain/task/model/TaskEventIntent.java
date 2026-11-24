package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 任务聚合状态迁移后应由持久化边界同事务追加的会话事件意图。
 */
@Getter
@RequiredArgsConstructor
public enum TaskEventIntent {
  /**
   * 幂等空操作，不追加新的会话事件。
   */
  NONE("none", "不追加事件"),

  /**
   * 追加常规任务状态快照变更事件。
   */
  TASK("task", "任务状态事件"),

  /**
   * 追加审批状态变更事件（如进入等待确认态）。
   */
  APPROVAL("approval", "审批状态事件"),

  /**
   * 追加交付项状态变更事件。
   */
  DELIVERY("delivery", "交付状态事件"),

  /**
   * 追加任务正式完成并提交结果的事件。
   */
  RESULT("result", "任务结果事件"),

  /**
   * 追加任务执行受阻或部分交付的错误事件。
   */
  ERROR("error", "任务受阻事件");

  /**
   * 事件意图的稳定小写编码。
   */
  private final String code;

  /**
   * 事件意图的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析事件意图；未知编码按非法输入拒绝。
   *
   * @param code 事件意图编码
   * @return 对应的事件意图枚举
   */
  public static TaskEventIntent fromCode(String code) {
    for (TaskEventIntent intent : values()) {
      if (intent.code.equals(code)) {
        return intent;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
