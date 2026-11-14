package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 用户对已有任务执行的控制动作，对应持久化动作表中的类型。
 */
@Getter
@RequiredArgsConstructor
public enum TaskActionKind {
  /**
   * 在任务执行或等待确认期间追加用户引导并推进目标修订。
   */
  STEER("steer", "运行中引导"),

  /**
   * 在任务尚未开始执行前修改排队目标。
   */
  EDIT("edit", "排队目标修改"),

  /**
   * 显式恢复受阻任务并授予新的预算周期。
   */
  RESUME("resume", "受阻任务恢复");

  /**
   * 数据库动作表与幂等键沿用的稳定小写编码。
   */
  private final String code;

  /**
   * 任务控制动作的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析任务控制动作；未知或空编码按非法输入拒绝。
   *
   * @param code 动作编码
   * @return 对应的任务动作枚举
   */
  public static TaskActionKind fromCode(String code) {
    for (TaskActionKind kind : values()) {
      if (kind.code.equals(code)) {
        return kind;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
