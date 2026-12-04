package com.donts.backend.agent.domain.task.model;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 派生子任务轨迹步骤类别。
 */
@Getter
@RequiredArgsConstructor
public enum DelegatedStepKind {
  /**
   * 子模型有界聚合后的思考摘要步骤。
   */
  THINKING("thinking", "思考分析"),
  /**
   * 子任务发起的只读工具调用步骤。
   */
  TOOL_CALL("tool_call", "工具调用"),
  /**
   * 子任务失败或被取消时记录的异常步骤。
   */
  ERROR("error", "异常记录");

  /**
   * 稳定的协议与持久化类别编码。
   */
  private final String code;

  /**
   * 步骤类别的中文含义说明。
   */
  private final String desc;
}
