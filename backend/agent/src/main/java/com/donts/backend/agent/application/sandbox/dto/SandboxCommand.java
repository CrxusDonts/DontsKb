package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/**
 * @param callId     框架稳定工具调用标识
 * @param inputHash  完整执行请求指纹
 * @param state      dispatched/succeeded/failed/unknown
 * @param exitCode   收到的真实退出码，未知为null
 * @param stdout     有界标准输出
 * @param stderr     有界错误输出
 * @param truncated  输出是否截断
 * @param command    有界命令原文（最多4096字符）
 * @param durationMs 执行耗时毫秒
 * @param startedAt  开始时刻
 * @param finishedAt 结束时刻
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
    boolean truncated,
    String command,
    Long durationMs,
    Instant startedAt,
    Instant finishedAt) {
  public SandboxCommand(
      String callId,
      String inputHash,
      String state,
      Integer exitCode,
      String stdout,
      String stderr,
      boolean truncated) {
    this(callId, inputHash, state, exitCode, stdout, stderr, truncated, null, null, null, null);
  }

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
