package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.*;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 产品固定SSE事件，所有code长度小于24且与客户端白名单一致。
 */
@Getter
@RequiredArgsConstructor
public enum SandboxEventKind {
  /**
   * 运行与回收状态。
   */
  STATE("sandbox_state", "沙箱运行状态变更"),
  /**
   * 正式作品回执。
   */
  READY("code_artifact_ready", "代码作品版本已发布"),
  /**
   * 保留候选的发布冲突。
   */
  FAILED("code_artifact_failed", "代码作品版本冲突或失败"),
  /**
   * 正式可恢复检查点。
   */
  CHECKPOINT("workspace_checkpointed", "工作区检查点已保存"),
  /**
   * 工作区自动采集或主动发布的产物。
   */
  WORKSPACE_OUTPUT("workspace_output", "工作区产物已同步"),
  /**
   * 沙箱命令执行记录更新。
   */
  SANDBOX_COMMAND("sandbox_command", "沙箱命令执行记录已更新");

  /**
   * 稳定协议编码。
   */
  @JsonValue private final String code;

  /**
   * 沙箱 SSE 事件类别的中文说明。
   */
  private final String desc;

  @JsonCreator
  public static SandboxEventKind from(String value) {
    for (SandboxEventKind kind : values()) {
      if (kind.code.equals(value)) {
        return kind;
      }
    }
    throw new IllegalArgumentException("sandbox_event_kind");
  }
}
