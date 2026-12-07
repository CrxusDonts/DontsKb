package com.donts.backend.agent.application.conversation.port;

/** 会话首轮任务完成后的异步标题生成触发端口。 */
public interface ConversationTitleGenerationTrigger {
  /**
   * 若会话符合首轮自动命名条件，异步调度一次轻量模型标题生成；任何失败均静默记录，不影响主任务状态。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param taskId 刚完成的任务标识
   * @param userPrompt 首轮用户任务目标
   * @param assistantAnswer 助手最终答复，可为空
   */
  void scheduleIfEligible(
      String ownerId,
      String conversationId,
      String taskId,
      String userPrompt,
      String assistantAnswer);
}
