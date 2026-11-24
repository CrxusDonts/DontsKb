package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 统一会话消息入口接受的显式或自动路由动作。
 */
@Getter
@RequiredArgsConstructor
public enum ConversationMessageAction {
  /**
   * 由服务端依据当前会话上下文与自然语言路由处理。
   */
  AUTO("auto", "自动判定"),

  /**
   * 显式创建独立新任务或关联修改任务。
   */
  NEW_TASK("new_task", "新建任务"),

  /**
   * 显式对指定运行中或待批任务追加引导并推进目标修订。
   */
  STEER("steer", "引导修改"),

  /**
   * 显式恢复指定受阻任务并开启新预算周期。
   */
  RESUME("resume", "恢复执行"),

  /**
   * 显式只读查询当前进展、阻断原因或已完成交付，零任务与沙箱副作用。
   */
  STATUS_QUERY("status_query", "查询进展");

  /**
   * 数据库与公开接口沿用的稳定小写编码。
   */
  private final String code;

  /**
   * 动作的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析会话消息动作；未知编码按非法输入拒绝。
   *
   * @param code 动作编码
   * @return 对应的消息动作枚举
   */
  public static ConversationMessageAction fromCode(String code) {
    for (ConversationMessageAction action : values()) {
      if (action.code.equals(code)) {
        return action;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
