package com.donts.backend.agent.infrastructure.engine.prompt;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Lazy;

/** 即使 Agent 暂未开放，也在应用启动时校验随包提示词，避免首个任务才发现缺件。 */
@Configuration(proxyBeanMethods = false)
public class AgentPromptConfiguration {
  @Bean
  @Lazy(false)
  AgentPrompts agentPrompts() {
    return AgentPrompts.bundled();
  }
}
