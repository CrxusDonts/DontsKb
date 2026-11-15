package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.sandbox.port.SandboxControl;
import com.donts.backend.agent.application.tavily.port.TavilyGateway;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxProperties;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxSessionSpec;
import org.junit.jupiter.api.Test;

class OwnerServiceRuntimeBoundaryTest {
  @Test
  void sandboxInfrastructureCannotSupplyBusinessCredentialsOrTemplate() {
    assertThat(SandboxProperties.class.getDeclaredFields())
        .extracting(java.lang.reflect.Field::getName)
        .doesNotContain("enabled", "e2bApiKey", "templateId");
  }

  @Test
  void providerCallsRequireOwnerAndFrozenVersion() throws Exception {
    assertThat(TavilyGateway.class.getMethod("available", String.class, String.class)).isNotNull();
    assertThat(SandboxControl.class.getMethod("kill", String.class, String.class, String.class))
        .isNotNull();
    assertThat(SandboxSessionSpec.class.getRecordComponents())
        .extracting(java.lang.reflect.RecordComponent::getName)
        .contains("ownerId", "credentialVersion");
  }
}
