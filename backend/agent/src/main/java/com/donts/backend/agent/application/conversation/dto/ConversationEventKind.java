package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 核心会话与任务执行事件类别；沙箱专属事件由 SandboxEventKind 单独定义。
 */
@Getter
@RequiredArgsConstructor
public enum ConversationEventKind {
  /**
   * 独立或关联任务的会话消息写入事件（允许 taskId 为空）。
   */
  MESSAGE("message", "会话消息事件"),

  /** 本会话的定时计划已变更，观察者重新读取计划列表。 */
  SCHEDULE_CHANGED("schedule_changed", "计划变更事件"),

  /**
   * 任务逐项交付状态更新事件。
   */
  DELIVERY("delivery", "交付状态事件"),

  /**
   * 完整任务状态快照变更事件。
   */
  TASK("task", "任务状态事件"),

  /**
   * 执行过程中模型或工具活动进度事件。
   */
  ACTIVITY("activity", "执行活动事件"),

  /**
   * 模型流式回答文本增量事件。
   */
  MESSAGE_DELTA("message_delta", "回答增量事件"),

  /**
   * 模型流式思考内容增量事件。
   */
  THINKING_DELTA("thinking_delta", "思考增量事件"),

  /**
   * 已提交的可见消息已闭合。
   */
  MESSAGE_CLOSED("message_closed", "消息闭合事件"),

  /**
   * 审批提案生成、变更或过期事件。
   */
  APPROVAL("approval", "审批状态事件"),

  /**
   * 任务完成并提交权威结果的事件。
   */
  RESULT("result", "任务结果事件"),

  /**
   * 任务阻塞或观察流需要重同步的错误事件。
   */
  ERROR("error", "任务错误事件"),

  /** 会话审批模式已切换。 */
  APPROVAL_MODE_CHANGED("approval_mode_changed", "审批模式变更事件"),

  /** 会话思考强度覆盖已切换或随模型切换自动重置。 */
  REASONING_EFFORT_CHANGED("reasoning_effort_changed", "思考强度变更事件"),

  /** 本会话触发了个人长期记忆保存、更新或遗忘（覆盖前台工具与后台异步沉淀）。 */
  MEMORY_UPDATED("memory_updated", "个人记忆变更事件"),

  /** 会话标题已更新（首轮异步模型命名或用户手动重命名）。 */
  TITLE_CHANGED("title_changed", "会话标题变更事件");

  /**
   * 数据库事件表与 SSE 事件名称沿用的稳定小写编码。
   */
  private final String code;

  /**
   * 会话事件类别的中文说明。
   */
  private final String desc;

  /**
   * 按稳定事件编码解析核心会话事件类别；未知编码按非法输入拒绝。
   *
   * @param code 事件类别编码
   * @return 对应的核心事件类别枚举
   */
  public static ConversationEventKind fromCode(String code) {
    for (ConversationEventKind kind : values()) {
      if (kind.code.equals(code)) {
        return kind;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
