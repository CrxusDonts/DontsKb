package com.donts.backend.agent.application.sandbox.dto;

import java.util.Arrays;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 沙箱单条命令的跟踪状态。
 */
@Getter
@RequiredArgsConstructor
public enum SandboxCommandState {

  /**
   * 命令已派发。
   */
  DISPATCHED("dispatched", "已派发"),

  /**
   * 命令执行成功。
   */
  SUCCEEDED("succeeded", "成功"),

  /**
   * 命令执行失败。
   */
  FAILED("failed", "失败"),

  /**
   * 命令结果未知。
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
   * @return 匹配的命令状态枚举
   */
  public static Optional<SandboxCommandState> findByCode(String code) {
    return Arrays.stream(values()).filter(state -> state.code.equals(code)).findFirst();
  }
}
