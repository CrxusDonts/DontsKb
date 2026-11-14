package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 持久化任务生命周期状态；与数据库约束和事件载荷保持稳定小写编码一致。
 */
@Getter
@RequiredArgsConstructor
public enum TaskStatus {
  /**
   * 任务已接纳并排队等待调度器领取执行。
   */
  QUEUED("queued", "排队等待"),

  /**
   * 任务正在执行中，持有活跃隔离租约。
   */
  RUNNING("running", "执行中"),

  /**
   * 收到取消信号，等待当前执行线程安全收尾。
   */
  STOPPING("stopping", "停止中"),

  /**
   * 任务已暂停并等待用户对产品审批提案作出决定。
   */
  WAITING_CONFIRMATION("waiting_confirmation", "等待确认"),

  /**
   * 任务已完成核验并提交权威结果。
   */
  COMPLETED("completed", "已完成"),

  /**
   * 任务执行受阻，需人工恢复、纠偏或重新发起。
   */
  BLOCKED("blocked", "执行受阻"),

  /**
   * 任务已被用户取消并终止。
   */
  CANCELLED("cancelled", "已取消");

  /**
   * 数据库与公开接口沿用的稳定小写状态编码。
   */
  private final String code;

  /**
   * 任务状态的中文说明。
   */
  private final String desc;

  /**
   * 按稳定状态编码解析枚举值；未知或空编码按非法输入拒绝。
   *
   * @param code 状态编码
   * @return 对应的任务状态枚举
   */
  public static TaskStatus fromCode(String code) {
    for (TaskStatus status : values()) {
      if (status.code.equals(code)) {
        return status;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
