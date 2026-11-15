package com.donts.backend.agent.application.sandbox.dto;

import java.util.Arrays;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 沙箱执行结果状态。
 */
@Getter
@RequiredArgsConstructor
public enum SandboxExecutionStatus {

  /**
   * 本次租约未执行命令或变更。
   */
  NOT_RUN("not_run", "未执行"),

  /**
   * 正在派发执行。
   */
  DISPATCHING("dispatching", "派发中"),

  /**
   * 执行成功。
   */
  SUCCEEDED("succeeded", "成功"),

  /**
   * 执行失败。
   */
  FAILED("failed", "失败"),

  /**
   * 执行结果未知。
   */
  UNKNOWN("unknown", "未知");

  /**
   * 持久化及协议稳定状态码。
   */
  private final String code;

  /**
   * 中文状态说明。
   */
  private final String desc;

  /**
   * 按稳定状态码查找枚举值。
   *
   * @param code 稳定状态码
   * @return 匹配的执行状态枚举
   */
  public static Optional<SandboxExecutionStatus> findByCode(String code) {
    return Arrays.stream(values()).filter(status -> status.code.equals(code)).findFirst();
  }
}
