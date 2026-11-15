package com.donts.backend.agent.application.model.port;

/** 模型端点的部署网络策略，不提供模型或凭据。 */
public interface ModelDefaults {
  default boolean allowsLoopbackHttp() {
    return false;
  }
}
