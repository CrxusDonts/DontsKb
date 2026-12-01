package com.donts.backend.agent.application.memory.port;

/** 和已验真的用户消息及任务关联一起提交待回顾来源。 */
public interface MemoryReviewSubmissions {
  void enqueue(String owner, String messageId);
}
