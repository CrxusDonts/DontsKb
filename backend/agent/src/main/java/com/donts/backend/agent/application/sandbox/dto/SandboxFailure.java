package com.donts.backend.agent.application.sandbox.dto;

import lombok.Getter;

/**
 * 只包含固定安全代码的运行故障，远端异常与token不透传。
 */
@Getter
public final class SandboxFailure extends RuntimeException {
  /**
   * 可用于任务blocker和修正提示的稳定码。
   */
  private final String code;

  public SandboxFailure(String code) {
    super(code);
    this.code = code;
  }

  /**
   * 按稳定沙箱失败原因枚举构造异常。
   *
   * @param failureCode 沙箱失败原因枚举
   */
  public SandboxFailure(SandboxFailureCode failureCode) {
    this(failureCode.getCode());
  }
}
