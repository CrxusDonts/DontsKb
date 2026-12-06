package com.donts.backend.agent.application.embedding.port;

/** 配置变更或连通测试成功后唤醒后台语义检索向量化 Worker 的轻量通知端口。 */
public interface EmbeddingIndexWakeup {
  /** 请求尽快唤醒后台向量化轮询（位于数据库事务内时延迟至提交后触发）。 */
  void requestWakeup();
}
