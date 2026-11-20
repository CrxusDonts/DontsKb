package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/**
 * @param status          安全运行状态
 * @param outcome         环境或收尾原因
 * @param resumable       存在已保存工作区
 * @param deadline        原硬期限
 * @param executionStatus 命令状态，与目标质量区分
 * @param allowInternet   本次沙箱是否允许出网
 * @param idleUntil       热保持截止时间，仅 idle 时非空
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.ALWAYS)
public record SandboxTaskView(
    String status,
    String outcome,
    boolean resumable,
    Instant deadline,
    String executionStatus,
    Boolean allowInternet,
    Instant idleUntil) {
  public SandboxTaskView {
    allowInternet = Boolean.TRUE.equals(allowInternet);
  }

  public SandboxTaskView(
      String status, String outcome, boolean resumable, Instant deadline, String executionStatus) {
    this(status, outcome, resumable, deadline, executionStatus, Boolean.FALSE, null);
  }
}
