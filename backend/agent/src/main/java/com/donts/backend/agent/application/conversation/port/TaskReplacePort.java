package com.donts.backend.agent.application.conversation.port;

import java.util.Optional;

/** 替换最近一轮任务时的准入核验、旧任务软标记、残留清理、标题重置与重放反查端口。 */
public interface TaskReplacePort {
  /**
   * 在调用方已持有的会话行锁与事务内，校验旧任务满足最近一轮替换全部条件，作废待确认提案（若有），
   * 软标记 {@code superseded_by_task_id = replacementTaskId}，清理旧任务待回顾记忆与情景向量，
   * 追加旧任务 {@code TASK} 事件，并在替换首轮时重置占位标题与 {@code auto_titled_task_id}。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param replaceTaskId 待替换的旧任务标识
   * @param expectedRevision 调用方观察到的旧任务目标修订号
   * @param replacementTaskId 即将入队的替代新任务标识
   * @param newContent 新消息正文（用于首轮替换时刷新占位标题）
   */
  void prepareAndSupersede(
      String ownerId,
      String conversationId,
      String replaceTaskId,
      long expectedRevision,
      String replacementTaskId,
      String newContent);

  /**
   * 依据替代新任务标识通过唯一索引反查被其替换的旧任务标识（用于幂等重放）。
   *
   * @param ownerId 可信账号标识
   * @param replacementTaskId 新任务标识
   * @return 被替换的旧任务标识；普通任务返回空
   */
  Optional<String> findSupersededTaskId(String ownerId, String replacementTaskId);
}
