package com.donts.backend.agent.domain.task.model;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 派生子任务轨迹步骤执行状态。
 */
@Getter
@RequiredArgsConstructor
public enum DelegatedStepStatus {
  /**
   * 步骤正在执行中，尚未记录完成时刻。
   */
  RUNNING("running", "执行中"),
  /**
   * 步骤已成功完成。
   */
  COMPLETED("completed", "已完成"),
  /**
   * 步骤执行失败。
   */
  FAILED("failed", "失败"),
  /**
   * 步骤因用户或父任务取消而中止。
   */
  CANCELLED("cancelled", "已取消");

  /**
   * 稳定的协议与持久化状态编码。
   */
  private final String code;

  /**
   * 步骤状态的中文含义说明。
   */
  private final String desc;
}
