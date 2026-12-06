package com.donts.backend.common.net;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.URI;
import org.junit.jupiter.api.Test;

class OutboundProxyConfigTest {
  @Test
  void buildsEncodedFetchAndProxyUrisStripsTrailingSlashesAndRedactsToken() {
    OutboundProxyConfig config =
        new OutboundProxyConfig("https://proxy.ddonts.com///", "  secret-proxy-token  ");

    assertThat(config.endpointUrl()).isEqualTo("https://proxy.ddonts.com");
    assertThat(config.bearerToken()).isEqualTo("secret-proxy-token");
    assertThat(config.bearerHeaderValue()).isEqualTo("Bearer secret-proxy-token");
    assertThat(config.isLoopbackHttp()).isFalse();
    assertThat(config.fetchUri("https://example.com/a b?k=1"))
        .isEqualTo(
            URI.create(
                "https://proxy.ddonts.com/fetch?url=https%3A%2F%2Fexample.com%2Fa%20b%3Fk%3D1"));
    assertThat(config.proxyUri("https://api.e2b.app/v2/sandboxes?metadata=dontskb_operation%3Dop"))
        .isEqualTo(
            URI.create(
                "https://proxy.ddonts.com/proxy?url=https%3A%2F%2Fapi.e2b.app%2Fv2%2Fsandboxes%3Fmetadata%3Ddontskb_operation%253Dop"));
    assertThat(config.toString()).doesNotContain("secret-proxy-token").contains("proxy.ddonts.com");
  }

  @Test
  void validatesEndpointAndBearerTokenAndRecognizesLoopbackTestProxy() {
    OutboundProxyConfig loopback = new OutboundProxyConfig("http://127.0.0.1:8787/", "tok");
    assertThat(loopback.isLoopbackHttp()).isTrue();

    assertThatThrownBy(() -> new OutboundProxyConfig("https://10.0.0.1", "tok"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new OutboundProxyConfig("http://proxy.ddonts.com", "tok"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new OutboundProxyConfig("https://proxy.ddonts.com", "   "))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new OutboundProxyConfig("https://proxy.ddonts.com", "bad\ntoken"))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void identifiesOfficialOpenAiEndpointsAndBuildsOpenAiPathProxyUris() {
    assertThat(OutboundProxyConfig.isOfficialOpenAiEndpoint("https://api.openai.com/v1")).isTrue();
    assertThat(OutboundProxyConfig.isOfficialOpenAiEndpoint("https://API.OPENAI.COM/v1")).isTrue();
    assertThat(OutboundProxyConfig.isOfficialOpenAiEndpoint("https://api.openai.com./v1")).isTrue();
    assertThat(OutboundProxyConfig.isOfficialOpenAiEndpoint("https://api.openai.com:443/v1"))
        .isTrue();
    assertThat(OutboundProxyConfig.isOfficialOpenAiEndpoint("https://api.openai.com")).isTrue();

    assertThat(OutboundProxyConfig.isOfficialOpenAiEndpoint("https://openrouter.ai/api/v1"))
        .isFalse();
    assertThat(OutboundProxyConfig.isOfficialOpenAiEndpoint("https://api.deepseek.com/v1"))
        .isFalse();
    assertThat(OutboundProxyConfig.isOfficialOpenAiEndpoint("http://api.openai.com/v1")).isFalse();
    assertThat(OutboundProxyConfig.isOfficialOpenAiEndpoint("https://api.openai.com:8443/v1"))
        .isFalse();
    assertThat(OutboundProxyConfig.isOfficialOpenAiEndpoint("https://api.openai.com.evil.com/v1"))
        .isFalse();
    assertThat(OutboundProxyConfig.isOfficialOpenAiEndpoint("https://sub.api.openai.com/v1"))
        .isFalse();
    assertThat(OutboundProxyConfig.isOfficialOpenAiEndpoint(null)).isFalse();
    assertThat(OutboundProxyConfig.isOfficialOpenAiEndpoint("   ")).isFalse();

    OutboundProxyConfig config =
        new OutboundProxyConfig("https://proxy.ddonts.com/", "secret-proxy-token");
    assertThat(config.openaiUri("/v1")).isEqualTo(URI.create("https://proxy.ddonts.com/openai/v1"));
    assertThat(config.openaiUri("/v1/"))
        .isEqualTo(URI.create("https://proxy.ddonts.com/openai/v1"));
    assertThat(config.openaiUri("")).isEqualTo(URI.create("https://proxy.ddonts.com/openai"));
    assertThat(config.openaiUri(null)).isEqualTo(URI.create("https://proxy.ddonts.com/openai"));
    assertThatThrownBy(() -> config.openaiUri("//evil.example/v1"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> config.openaiUri("/v1 bad"))
        .isInstanceOf(IllegalArgumentException.class);
  }
}
