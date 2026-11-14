package com.donts.backend.agent;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

/**
 * 提供模拟沙箱连接、有效身份和测试用的依赖提供器。
 */
final class SandboxFixtures {
  private SandboxFixtures() {}

  static com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession connection() {
    return new com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession(
        org.mockito.Mockito.mock(io.agentscope.harness.agent.sandbox.Sandbox.class),
        null,
        new okhttp3.OkHttpClient(),
        null,
        "test-only",
        null);
  }

  static com.donts.backend.identity.api.ExecutionIdentity activeIdentity() {
    var identity = org.mockito.Mockito.mock(com.donts.backend.identity.api.ExecutionIdentity.class);
    org.mockito.Mockito.when(identity.isActive(org.mockito.ArgumentMatchers.any()))
        .thenReturn(true);
    return identity;
  }

  static <T> ObjectProvider<T> provider(Class<T> type, T value) {
    var factory = new StaticListableBeanFactory();
    factory.addBean("test-value", value);
    return factory.getBeanProvider(type);
  }
}
