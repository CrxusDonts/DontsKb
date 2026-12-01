package com.donts.backend.agent.domain.task.model;

/** 一轮真实历史问答及已记录的状态。
 * @param taskId 本会话的来源任务，分支继承的对话文字为空
 * @param question 用户目标或消息，独立的助手消息为空
 * @param answer 已记录的回答或解释，可为空
 * @param status 本会话的任务状态，仅继承文字时为空
 * @param reason 已记录的受阻原因，可为空
 */
public record ConversationExchange(
    String taskId, String question, String answer, String status, String reason) {
  /** 从选中位置继承原角色的文字，包括单独的用户消息或助手消息。 */
  public static ConversationExchange inherited(String question, String answer) {
    return new ConversationExchange(null, question, answer, null, null);
  }

  public ConversationExchange(String taskId, String question, String answer) {
    this(taskId, question, answer, "completed", null);
  }
}
