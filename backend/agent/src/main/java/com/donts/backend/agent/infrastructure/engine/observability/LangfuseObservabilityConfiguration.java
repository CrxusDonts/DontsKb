package com.donts.backend.agent.infrastructure.engine.observability;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Langfuse OpenTelemetry 追踪基础设施装配配置。 */
@Configuration
@EnableConfigurationProperties(LangfuseTracingProperties.class)
public class LangfuseObservabilityConfiguration {

  @Bean(destroyMethod = "close")
  LangfuseSdkHandle langfuseSdkHandle(
      LangfuseTracingProperties properties,
      @Value("${backend.agent.allow-loopback-http:false}") boolean allowLoopbackHttp) {
    return LangfuseSdkHandle.create(properties, allowLoopbackHttp);
  }
}
