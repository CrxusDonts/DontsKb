package com.donts.backend.agent.infrastructure.engine.observability;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.StatusCode;
import io.opentelemetry.sdk.OpenTelemetrySdk;
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import io.opentelemetry.sdk.trace.SdkTracerProvider;
import io.opentelemetry.sdk.trace.data.SpanData;
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor;
import org.junit.jupiter.api.Test;

class SafeErrorRecorderTest {

  @Test
  void stripsRuntimeCredentialsWhilePreservingDiagnosticMessageDetails() {
    String raw =
        "400 INVALID_ARGUMENT: unknown field 'thinkingBudget' Basic authentication failed "
            + "headers: Authorization: Bearer secret-jwt-token, "
            + "Authorization: Basic cGstbGYtMTIzNDpzay1sZi01Njc4, "
            + "Proxy-Authorization: Basic dXNlcjpwYXNzMTIz, "
            + "x-goog-api-key: AIzaSyDummyKeyValue1234567890123456, "
            + "x-api-key=sk-proj-abcdef1234567890, "
            + "X-Proxy-Authorization: Basic cHJveHk6c2VjcmV0, "
            + "X-Proxy-Authorization: Bearer proxy-secret-999, "
            + "langfuse pk-lf-12345678-aaaa sk-lf-87654321-bbbb, "
            + "url=https://user:pass123@example.com/v1?key=AIzaSyAnotherKey1234567890&foo=bar";

    String scrubbed = SafeErrorRecorder.scrubCredentialsOnly(raw);

    assertThat(scrubbed).contains("400 INVALID_ARGUMENT: unknown field 'thinkingBudget'");
    assertThat(scrubbed).contains("Basic authentication failed");
    assertThat(scrubbed).contains("foo=bar");
    assertThat(scrubbed).doesNotContain("secret-jwt-token");
    assertThat(scrubbed).doesNotContain("cGstbGYtMTIzNDpzay1sZi01Njc4");
    assertThat(scrubbed).doesNotContain("dXNlcjpwYXNzMTIz");
    assertThat(scrubbed).doesNotContain("cHJveHk6c2VjcmV0");
    assertThat(scrubbed).doesNotContain("AIzaSyDummyKeyValue1234567890123456");
    assertThat(scrubbed).doesNotContain("sk-proj-abcdef1234567890");
    assertThat(scrubbed).doesNotContain("proxy-secret-999");
    assertThat(scrubbed).doesNotContain("pk-lf-12345678-aaaa");
    assertThat(scrubbed).doesNotContain("sk-lf-87654321-bbbb");
    assertThat(scrubbed).doesNotContain("pass123");
    assertThat(scrubbed).doesNotContain("AIzaSyAnotherKey1234567890");
  }

  @Test
  void recordsErrorLevelSafeMessageAndErrorMetadataOnSpan() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      Span span = sdk.getTracer("test").spanBuilder("op").startSpan();
      BusinessException business = new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
      SafeErrorRecorder.recordError(span, business);
      span.end();

      Span incompleteSpan = sdk.getTracer("test").spanBuilder("op2").startSpan();
      SafeErrorRecorder.recordError(
          incompleteSpan,
          new IncompleteModelOutputException(
              IncompleteModelOutputException.Reason.REQUEST_TIMEOUT));
      incompleteSpan.end();

      assertThat(exporter.getFinishedSpanItems()).hasSize(2);
      SpanData first = exporter.getFinishedSpanItems().get(0);
      assertThat(first.getStatus().getStatusCode()).isEqualTo(StatusCode.ERROR);
      assertThat(first.getAttributes().get(AttributeKey.stringKey("langfuse.observation.level")))
          .isEqualTo("ERROR");
      assertThat(first.getAttributes().get(AttributeKey.stringKey("error.type")))
          .isEqualTo("BusinessException");
      assertThat(
              first
                  .getAttributes()
                  .get(AttributeKey.stringKey("langfuse.observation.metadata.error_code")))
          .isEqualTo(ErrorCode.AGENT_MODEL_UNAVAILABLE.getCode());

      SpanData second = exporter.getFinishedSpanItems().get(1);
      assertThat(
              second
                  .getAttributes()
                  .get(AttributeKey.stringKey("langfuse.observation.metadata.termination_reason")))
          .isEqualTo("REQUEST_TIMEOUT");
    } finally {
      provider.close();
    }
  }
}
