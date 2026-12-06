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

  /**
   * 按稳定沙箱失败原因枚举与脱敏根因构造异常；异常消息仍只保留稳定码，避免对外透传远端细节或凭据。
   *
   * @param failureCode 沙箱失败原因枚举
   * @param cause 已脱敏且有界截断的根因异常
   */
  public SandboxFailure(SandboxFailureCode failureCode, Throwable cause) {
    super(failureCode.getCode(), cause);
    this.code = failureCode.getCode();
  }
}
