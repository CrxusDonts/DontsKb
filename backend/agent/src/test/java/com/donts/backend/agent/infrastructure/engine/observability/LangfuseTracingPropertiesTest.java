package com.donts.backend.agent.infrastructure.engine.observability;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.junit.jupiter.api.Test;

class LangfuseTracingPropertiesTest {

  @Test
  void autoEnablesWhenAllRequiredSettingsPresentAndDisablesWhenExplicitlyFalse() {
    LangfuseTracingProperties properties = new LangfuseTracingProperties();
    assertThat(properties.isActive()).isFalse();

    properties.setBaseUrl("https://cloud.langfuse.com");
    properties.setPublicKey("pk-lf-test-public");
    properties.setSecretKey("sk-lf-test-secret");
    assertThat(properties.isActive()).isTrue();

    properties.setEnabled(Boolean.FALSE);
    assertThat(properties.isActive()).isFalse();

    properties.setEnabled(Boolean.TRUE);
    assertThat(properties.isActive()).isTrue();

    properties.setSecretKey("   ");
    assertThat(properties.isActive()).isFalse();
  }

  @Test
  void normalizesLangfuseOtlpTracesEndpoint() {
    LangfuseTracingProperties root = configured("https://cloud.langfuse.com/");
    assertThat(root.resolvedTracesEndpoint(false))
        .isEqualTo("https://cloud.langfuse.com/api/public/otel/v1/traces");

    LangfuseTracingProperties usOtel = configured("https://us.cloud.langfuse.com/api/public/otel/");
    assertThat(usOtel.resolvedTracesEndpoint(false))
        .isEqualTo("https://us.cloud.langfuse.com/api/public/otel/v1/traces");

    LangfuseTracingProperties full =
        configured("https://cloud.langfuse.com/api/public/otel/v1/traces");
    assertThat(full.resolvedTracesEndpoint(false))
        .isEqualTo("https://cloud.langfuse.com/api/public/otel/v1/traces");
  }

  @Test
  void rejectsNonHttpsUnlessLoopbackExplicitlyAllowed() {
    LangfuseTracingProperties plainHttp = configured("http://cloud.langfuse.com");
    assertThatThrownBy(() -> plainHttp.resolvedTracesEndpoint(false))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> plainHttp.resolvedTracesEndpoint(true))
        .isInstanceOf(IllegalArgumentException.class);

    LangfuseTracingProperties loopbackV4 = configured("http://127.0.0.1:4318");
    assertThatThrownBy(() -> loopbackV4.resolvedTracesEndpoint(false))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(loopbackV4.resolvedTracesEndpoint(true))
        .isEqualTo("http://127.0.0.1:4318/api/public/otel/v1/traces");

    LangfuseTracingProperties loopbackV6 = configured("http://[::1]:4318");
    assertThat(loopbackV6.resolvedTracesEndpoint(true))
        .isEqualTo("http://[::1]:4318/api/public/otel/v1/traces");

    LangfuseTracingProperties malformed = configured("not a valid url");
    assertThatThrownBy(() -> malformed.resolvedTracesEndpoint(true))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void encodesBasicAuthAndMasksSecretKeyInToString() {
    LangfuseTracingProperties properties = configured("https://cloud.langfuse.com");
    String expected =
        "Basic "
            + Base64.getEncoder()
                .encodeToString(
                    "pk-lf-test-public:sk-lf-super-secret".getBytes(StandardCharsets.UTF_8));

    assertThat(properties.basicAuthHeaderValue()).isEqualTo(expected);
    assertThat(properties.toString()).doesNotContain("sk-lf-super-secret");
    assertThat(properties.toString()).contains("pk-lf-test-public");
  }

  private static LangfuseTracingProperties configured(String baseUrl) {
    LangfuseTracingProperties properties = new LangfuseTracingProperties();
    properties.setBaseUrl(baseUrl);
    properties.setPublicKey("pk-lf-test-public");
    properties.setSecretKey("sk-lf-super-secret");
    return properties;
  }
}
