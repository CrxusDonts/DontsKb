package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.infrastructure.engine.trace.TraceText;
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
}
