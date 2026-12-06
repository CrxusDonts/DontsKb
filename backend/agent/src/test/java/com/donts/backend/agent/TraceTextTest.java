package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.execution.TraceText;
import org.junit.jupiter.api.Test;

class TraceTextTest {
  @Test
  void scrubsCredentialsEvenInsideNonJsonDiagnosticText() {
    String text =
        "error: {\"apiKey\":\"synthetic-private-value\"} Authorization: Bearer synthetic-bearer https://example.test/x?X-Amz-Signature=synthetic-signature";
    assertThat(TraceText.output(text))
        .doesNotContain("synthetic-private-value", "synthetic-bearer", "synthetic-signature")
        .contains("redacted");
  }

  @Test
  void preservesBenignIdentifiersWhileRedactingRealProviderKeys() {
    String benign =
        "warnings: mermaid_unverified_e2b_unavailable, e2b_not_configured, task-manager, disk-cache, mask-rcnn, token_limit";
    assertThat(TraceText.scrub(benign)).isEqualTo(benign);

    String leaked =
        "failed with e2b_9f8e7d6c5b4a32109f8e7d6c5b4a32109f8e7d6c and sk-proj-aBcDeFgHiJkLmNoPqRsTuVwXyZ012345";
    assertThat(TraceText.scrub(leaked)).isEqualTo("failed with [redacted] and [redacted]");
  }
}
