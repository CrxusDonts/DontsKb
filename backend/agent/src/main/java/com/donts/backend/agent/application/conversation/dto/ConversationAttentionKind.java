package com.donts.backend.agent.application.conversation.dto;

import com.fasterxml.jackson.annotation.*;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 可定位事项的类别，不是会话状态。
 */
@Getter
@RequiredArgsConstructor
public enum ConversationAttentionKind {
  /**
   * 任务仍在处理。
   */
  TASK("task", "待关注任务"),
  /**
   * 正在等待用户决定。
   */
  APPROVAL("approval", "待处理审批");

  /**
   * 稳定公开编码。
   */
  @JsonValue private final String code;

  /**
   * 待关注事项类别的中文说明。
   */
  private final String desc;

  @JsonCreator
  public static ConversationAttentionKind from(String code) {
    for (ConversationAttentionKind kind : values()) {
      if (kind.code.equals(code)) {
        return kind;
      }
    }
    throw new IllegalArgumentException("conversation_attention_kind");
  }
}
