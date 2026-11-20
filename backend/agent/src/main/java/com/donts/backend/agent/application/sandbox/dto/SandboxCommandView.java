package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/**
 * 面向工作台「文件与终端」视图的沙箱命令执行记录。
 *
 * @param callId 工具调用标识
 * @param command 有界命令文本
 * @param state 命令状态：dispatched/succeeded/failed/unknown
 * @param exitCode 退出码
 * @param stdout 有界标准输出
 * @param stderr 有界错误输出
 * @param truncated 是否发生截断
 * @param durationMs 执行耗时毫秒
 * @param startedAt 开始时刻
 * @param finishedAt 结束时刻
 */
@Builder
@JsonInclude(JsonInclude.Include.ALWAYS)
public record SandboxCommandView(
    String callId,
    String command,
    String state,
    Integer exitCode,
    String stdout,
    String stderr,
    boolean truncated,
    Long durationMs,
    Instant startedAt,
    Instant finishedAt) {
  public static SandboxCommandView of(SandboxCommand cmd) {
    return SandboxCommandView.builder()
        .callId(cmd.callId())
        .command(cmd.command())
        .state(cmd.state())
        .exitCode(cmd.exitCode())
        .stdout(cmd.stdout() == null ? "" : cmd.stdout())
        .stderr(cmd.stderr() == null ? "" : cmd.stderr())
        .truncated(cmd.truncated())
        .durationMs(cmd.durationMs())
        .startedAt(cmd.startedAt())
        .finishedAt(cmd.finishedAt())
        .build();
  }
}
