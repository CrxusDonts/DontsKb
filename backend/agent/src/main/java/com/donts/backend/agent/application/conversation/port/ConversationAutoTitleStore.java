package com.donts.backend.agent.application.conversation.port;

/** 会话首轮异步自动命名的资格核验与原子写回持久化端口。 */
public interface ConversationAutoTitleStore {
  /**
   * 检查会话是否仍满足首轮自动命名条件：归属匹配、非分支会话、未被手动命名、尚未写入 {@code auto_titled_task_id}
   * 且非替换已完成任务不超过 1 个。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 符合自动命名条件时返回 {@code true}
   */
  boolean isEligibleForAutoTitle(String ownerId, String conversationId);

  /**
   * 在会话行锁事务内原子写入自动生成的标题并记录 {@code auto_titled_task_id}；若期间已被手动命名、
   * 已有其他任务完成自动命名或源任务已被替换则静默放弃，更新成功时同事务追加 {@code title_changed} 会话事件。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param taskId 触发本次自动命名的已完成任务标识
   * @param title 已清洗校验的目标标题
   * @return 实际写入并发布事件时返回 {@code true}
   */
  boolean applyAutoTitle(String ownerId, String conversationId, String taskId, String title);
}
