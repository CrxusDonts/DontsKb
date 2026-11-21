package com.donts.backend.agent.infrastructure.persistence.task;

/**
 * One stored closed message projected with its owning task for batched snapshot loading.
 *
 * @param taskId owning task identifier
 * @param id stable message identifier
 * @param ordinal task-local position
 * @param content committed text
 */
public record TaskStreamMessageRow(String taskId, String id, long ordinal, String content) {
  /** 转为单任务闭合消息行视图。 */
  public StreamMessageRow toStreamMessageRow() {
    return new StreamMessageRow(id, ordinal, content);
  }
}
