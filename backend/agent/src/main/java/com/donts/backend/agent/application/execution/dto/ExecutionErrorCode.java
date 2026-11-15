package com.donts.backend.agent.application.execution.dto;

import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 执行时间线条目关联的诊断错误编码。
 */
@Getter
@RequiredArgsConstructor
public enum ExecutionErrorCode {
  /**
   * 工具显式以错误终态结束执行。
   */
  TOOL_RETURNED_ERROR("tool_returned_error", "工具返回错误"),

  /**
   * 工具在出现非业务异常后结束，真实外部副作用未确认。
   */
  TOOL_EXECUTION_UNCONFIRMED("tool_execution_unconfirmed", "工具执行结果未确认");

  /**
   * 时间线摘要与详情载荷沿用的稳定错误码。
   */
  private final String code;

  /**
   * 错误码的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码查找匹配的诊断错误枚举。
   *
   * @param code 诊断错误编码
   * @return 匹配的诊断错误枚举，未匹配时返回空
   */
  public static Optional<ExecutionErrorCode> findByCode(String code) {
    for (ExecutionErrorCode value : values()) {
      if (value.code.equals(code)) {
        return Optional.of(value);
      }
    }
    return Optional.empty();
  }
}
