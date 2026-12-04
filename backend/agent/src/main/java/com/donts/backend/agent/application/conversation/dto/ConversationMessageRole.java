package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 会话消息的发送角色。
 */
@Getter
@RequiredArgsConstructor
public enum ConversationMessageRole {
  /**
   * 终端用户发出的消息。
   */
  USER("user", "用户"),

  /**
   * 助手直接发出的状态答复、澄清提问或任务说明。
   */
  ASSISTANT("assistant", "助手"),

  /**
   * 系统生成的定时指令或上下文压缩边界消息。
   */
  SYSTEM("system", "系统");

  /**
   * 数据库与公开协议沿用的稳定小写角色编码。
   */
  private final String code;

  /**
   * 角色的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析会话消息角色；未知编码按非法输入拒绝。
   *
   * @param code 角色编码
   * @return 对应的角色枚举
   */
  public static ConversationMessageRole fromCode(String code) {
    for (ConversationMessageRole role : values()) {
      if (role.code.equals(code)) {
        return role;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
