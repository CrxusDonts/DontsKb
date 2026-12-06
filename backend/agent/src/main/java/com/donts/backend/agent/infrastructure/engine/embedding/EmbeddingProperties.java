package com.donts.backend.agent.infrastructure.engine.embedding;

import com.donts.backend.agent.application.embedding.port.EmbeddingNetworkPolicy;
import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/** 语义检索 Embedding 客户端运行属性配置。 */
@Component
@ConfigurationProperties(prefix = "backend.agent.embedding")
@Getter
@Setter
public class EmbeddingProperties implements EmbeddingNetworkPolicy {
  /** 是否允许访问本机回环明文 HTTP 端点（仅用于本地隔离测试，生产默认 {@code false}）。 */
  private boolean allowLoopbackHttp = false;

  @Override
  public boolean allowLoopbackHttp() {
    return allowLoopbackHttp;
  }
}
