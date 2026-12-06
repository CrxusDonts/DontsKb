package com.donts.backend.agent.infrastructure.sandbox;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import org.junit.jupiter.api.Test;

class E2bSessionBridgeTest {

  @Test
  void sanitizeCauseRedactsSecretsAndUrlsWhilePreservingBenignIdentifiers() {
    IOException sensitive =
        new IOException(
            "POST https://api.e2b.app/sandboxes?token=abc failed with Authorization: Bearer secret-tok and e2b_9f8e7d6c5b4a32109f8e7d6c5b4a32109f8e7d6c");
    String scrubbed = E2bSessionBridge.sanitizeCause(sensitive);

    assertThat(scrubbed)
        .startsWith("IOException:")
        .contains("[redacted]")
        .doesNotContain(
            "api.e2b.app", "secret-tok", "e2b_9f8e7d6c5b4a32109f8e7d6c5b4a32109f8e7d6c");

    IllegalStateException benign =
        new IllegalStateException(
            "mermaid_unverified_e2b_unavailable token_limit key_not_found task-manager");
    assertThat(E2bSessionBridge.sanitizeCause(benign))
        .isEqualTo(
            "IllegalStateException:mermaid_unverified_e2b_unavailable token_limit key_not_found task-manager");
  }
}
