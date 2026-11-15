package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;

/**
 * @param callId    框架稳定工具调用标识
 * @param inputHash 完整执行请求指纹
 * @param state     dispatched/succeeded/failed/unknown
 * @param exitCode  收到的真实退出码，未知为null
 * @param stdout    有界标准输出
 * @param stderr    有界错误输出
 * @param truncated 输出是否截断
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.ALWAYS)
public record SandboxCommand(
    String callId,
    String inputHash,
    String state,
    Integer exitCode,
    String stdout,
    String stderr,
    boolean truncated) {
  @Override
  public String toString() {
    return "SandboxCommand[state=" + state + ", output=REDACTED]";
  }

  /**
   * 输出在Builder日志中同样脱敏。
   */
  public static class SandboxCommandBuilder {
    @Override
    public String toString() {
      return "SandboxCommandBuilder[output=REDACTED]";
    }
  }
}
