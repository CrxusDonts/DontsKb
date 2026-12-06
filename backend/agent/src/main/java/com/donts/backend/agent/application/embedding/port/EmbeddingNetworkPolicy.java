package com.donts.backend.agent.application.embedding.port;

/** Embedding 出站端点网络策略端口（隔离配置属性与业务逻辑）。 */
public interface EmbeddingNetworkPolicy {
  /** 是否允许测试环境下的本机回环明文 HTTP 端点（生产默认 {@code false}）。 */
  default boolean allowLoopbackHttp() {
    return false;
  }
}
