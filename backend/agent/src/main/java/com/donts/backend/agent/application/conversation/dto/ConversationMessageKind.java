package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 会话消息的业务分类，区分用户输入、无副作用状态答复、对象澄清和任务关联消息。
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

  /** 首轮即可完成的普通会话答复。 */
  ANSWER("answer", "答复"),

  /**
   * 存在多个同等合理候选对象时，助手向用户发出的精确定位澄清问题。
   */
  CLARIFICATION("clarification", "澄清提问"),

  /**
   * 明确指向新建、引导或恢复任务关联的助手回执消息。
   */
  TASK_LINK("task_link", "任务关联");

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
