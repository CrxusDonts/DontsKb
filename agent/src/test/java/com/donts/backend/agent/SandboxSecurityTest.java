package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.infrastructure.sandbox.SandboxStateVault;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxProperties;
import java.util.*;
import org.junit.jupiter.api.Test;

class SandboxSecurityTest {
  @Test
  void stateIsEncryptedAuthenticatedAndBoundToOwnerAndProductRun() {
    var properties = new SandboxProperties();
    properties.setStateMasterKey(Base64.getEncoder().encodeToString(new byte[32]));
    var vault = new SandboxStateVault(properties);
    String token = "envd-sensitive-fixture";
    String sealed = vault.seal("owner", "run", "{\"envdAccessToken\":\"" + token + "\"}");
    assertThat(sealed).doesNotContain(token);
    assertThat(vault.open("owner", "run", sealed)).contains(token);
    assertThatThrownBy(() -> vault.open("other", "run", sealed))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(() -> vault.open("owner", "other", sealed))
        .isInstanceOf(RuntimeException.class);
    assertThat(properties.toString()).doesNotContain(properties.getStateMasterKey());
  }

  @Test
  void missingStateKeyCannotEnableCapability() {
    var properties = new SandboxProperties();
    properties.setEnabled(true);
    properties.setTemplateId("private-fixed");
    properties.setE2bApiKey("fixture");
    assertThat(properties.available()).isFalse();
    assertThat(properties.missing()).contains("stateMasterKey");
    assertThatThrownBy(() -> new SandboxStateVault(properties).seal("owner", "run", "secret"))
        .isInstanceOf(RuntimeException.class);
  }
}
