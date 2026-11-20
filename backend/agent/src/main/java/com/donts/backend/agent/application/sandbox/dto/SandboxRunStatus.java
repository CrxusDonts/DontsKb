package com.donts.backend.agent.application.sandbox.dto;

import java.util.Arrays;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 沙箱运行生命周期状态。
 */
@Getter
@RequiredArgsConstructor
public enum SandboxRunStatus {

  /**
   * 尚未启动沙箱。
   */
  NOT_STARTED("not_started", "未启动"),

  /**
   * 正在创建远程沙箱。
   */
  CREATING("creating", "创建中"),

  /**
   * 沙箱正在运行。
   */
  RUNNING("running", "运行中"),

  /**
   * 沙箱处于会话热保持状态，可被同会话后续任务秒级续接。
   */
  IDLE("idle", "热保持中"),

  /**
   * 正在关闭沙箱。
   */
  CLOSING("closing", "关闭中"),

  /**
   * 沙箱状态未知。
   */
  UNKNOWN("unknown", "未知"),

  /**
   * 沙箱已关闭。
   */
  CLOSED("closed", "已关闭"),

  /**
   * 沙箱运行失败。
   */
  FAILED("failed", "失败");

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
   * @return 匹配的状态枚举
   */
  public static Optional<SandboxRunStatus> findByCode(String code) {
    return Arrays.stream(values()).filter(status -> status.code.equals(code)).findFirst();
  }
}
