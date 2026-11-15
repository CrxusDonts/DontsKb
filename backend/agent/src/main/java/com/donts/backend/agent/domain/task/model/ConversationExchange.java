package com.donts.backend.agent.domain.task.model;

/** 一轮真实历史问答及已记录的状态。
 * @param taskId 来源任务
 * @param question 用户目标
 * @param answer 已记录的回答或解释，可为空
 * @param status 真实任务状态
 * @param reason 已记录的受阻原因，可为空
 */
public record ConversationExchange(
    String taskId, String question, String answer, String status, String reason) {
  public ConversationExchange(String taskId, String question, String answer) {
    this(taskId, question, answer, "completed", null);
  }
}
