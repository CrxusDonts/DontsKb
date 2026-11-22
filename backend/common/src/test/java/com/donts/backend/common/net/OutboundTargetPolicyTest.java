package com.donts.backend.common.net;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.InetAddress;
import java.net.URI;
import java.util.List;
import org.junit.jupiter.api.Test;

class OutboundTargetPolicyTest {
  @Test
  void blocksReservedSuffixesCgnatBenchmarkingAndIpv6ReservedRanges() throws Exception {
    for (String blocked :
        List.of(
            "https://100.64.0.1/x",
            "https://100.127.255.254/x",
            "https://198.18.0.1/x",
            "https://198.19.255.254/x",
            "https://192.0.0.1/x",
            "https://192.0.2.1/x",
            "https://198.51.100.1/x",
            "https://203.0.113.1/x",
            "https://host.arpa/x",
            "https://service.internal/x",
            "https://bad.invalid/x",
            "https://printer.local/x",
            "https://sub.localhost/x",
            "https://singlelabel/x",
            "https://[64:ff9b::1]/x",
            "https://[2001::1]/x",
            "https://[2001:db8::1]/x",
            "https://[2002::1]/x",
            "https://[3ffe::1]/x",
            "https://[3fff::1]/x",
            "https://0177.0.0.1/x",
            "https://user:pass@example.com/x")) {
      assertThatThrownBy(() -> OutboundTargetPolicy.parsePublicWebUri(blocked))
          .as("public web blocked: %s", blocked)
          .isInstanceOf(IllegalArgumentException.class);
      assertThatThrownBy(() -> OutboundTargetPolicy.validateEndpointWithoutDns(blocked, false))
          .as("endpoint blocked: %s", blocked)
          .isInstanceOf(IllegalArgumentException.class);
    }

    assertThat(OutboundTargetPolicy.isPublicAddress(InetAddress.getByName("93.184.216.34")))
        .isTrue();
    assertThat(OutboundTargetPolicy.isPublicAddress(InetAddress.getByName("100.64.0.1"))).isFalse();
    assertThat(OutboundTargetPolicy.isPublicAddress(InetAddress.getByName("198.18.0.1"))).isFalse();
    assertThat(OutboundTargetPolicy.isPublicAddress(InetAddress.getByName("3ffe::1"))).isFalse();
    assertThat(OutboundTargetPolicy.isPublicAddress(InetAddress.getByName("3fff::1"))).isFalse();
  }

  @Test
  void distinguishesPublicWebFromStrictApiEndpointRules() {
    URI web = OutboundTargetPolicy.parsePublicWebUri("http://example.com/a?x=1#frag");
    assertThat(web.toString()).isEqualTo("http://example.com/a?x=1");
    assertThatThrownBy(() -> OutboundTargetPolicy.parsePublicWebUri("https://example.com:8443/"))
        .isInstanceOf(IllegalArgumentException.class);

    assertThatThrownBy(
            () ->
                OutboundTargetPolicy.validateEndpointWithoutDns("https://example.com/a?x=1", false))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                OutboundTargetPolicy.validateEndpointWithoutDns(
                    "https://example.com/a#frag", false))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(
            OutboundTargetPolicy.normalizeBaseEndpoint(
                "https://proxy.example.com:8443/v1///", false))
        .isEqualTo("https://proxy.example.com:8443/v1");
    assertThat(
            OutboundTargetPolicy.validateEndpointWithoutDns("http://127.0.0.1:8080/mcp", true)
                .getHost())
        .isEqualTo("127.0.0.1");
  }
}
