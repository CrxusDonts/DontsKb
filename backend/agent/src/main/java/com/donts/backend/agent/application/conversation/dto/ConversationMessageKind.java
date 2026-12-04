package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 会话消息的业务分类，区分用户输入与无副作用状态答复。
 */
@Getter
@RequiredArgsConstructor
public enum ConversationMessageKind {
  /**
   * 用户提交的原始消息或指令。
   */
  USER_INPUT("user_input", "用户输入"),

  /**
   * 助手针对进度或现状查询生成的独立答复，不改动任何任务状态或预算。
   */
  STATUS_REPLY("status_reply", "状态答复"),

  /** 分支在锚点冻结的历史文字。 */
  FORK_HISTORY("fork_history", "分支历史"),

  /** 手动会话级上下文压缩生成的结构化交接摘要边界消息。 */
  COMPACTION_SUMMARY("compaction_summary", "上下文压缩摘要");

  /**
   * 数据库与公开接口沿用的稳定小写编码。
   */
  private final String code;

  /**
   * 消息分类的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析会话消息分类；未知编码按非法输入拒绝。
   *
   * @param code 消息分类编码
   * @return 对应的消息分类枚举
   */
  public static ConversationMessageKind fromCode(String code) {
    for (ConversationMessageKind kind : values()) {
      if (kind.code.equals(code)) {
        return kind;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
