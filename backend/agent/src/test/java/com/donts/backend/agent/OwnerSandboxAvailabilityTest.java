package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.infrastructure.sandbox.OwnerSandboxAvailability;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxProperties;
import java.util.Base64;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class OwnerSandboxAvailabilityTest {
  @Test
  void availabilityUsesTheTrustedOwnerAndTaskTemplateKeepsItsFrozenVersion() {
    var connections = mock(ToolServiceConnections.class);
    when(connections.current("owner", ToolServiceProvider.E2B))
        .thenReturn(
            Optional.of(
                new ToolServiceConnection(
                    "owner",
                    ToolServiceProvider.E2B,
                    "v2",
                    "new-key",
                    "new-template",
                    false,
                    null)));
    when(connections.forTask("owner", "task", ToolServiceProvider.E2B))
        .thenReturn(
            Optional.of(
                new ToolServiceConnection(
                    "owner",
                    ToolServiceProvider.E2B,
                    "v1",
                    "old-key",
                    "old-template",
                    false,
                    null)));
    var properties = new SandboxProperties();
    properties.setStateMasterKey(Base64.getEncoder().encodeToString(new byte[32]));
    var availability = new OwnerSandboxAvailability(connections, properties);
    assertThat(availability.available("owner")).isTrue();
    assertThat(availability.available("other")).isFalse();
    assertThat(availability.missing("other")).containsExactly("e2bService");
    assertThat(availability.templateId("owner")).isEqualTo("new-template");
    assertThat(availability.taskTemplate("owner", "task")).isEqualTo("old-template");
    assertThat(availability.credentialVersion("owner", "task")).isEqualTo("v1");
    assertThat(availability.taskTemplate("other", "task")).isNull();
    assertThatThrownBy(() -> availability.credentialVersion("other", "task"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
  }
}
