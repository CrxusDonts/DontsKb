package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.infrastructure.mcp.credential.McpCredentialCipher;
import com.donts.backend.agent.infrastructure.mcp.transport.McpEndpointPolicy;
import com.donts.backend.agent.interfaces.http.mcp.dto.McpCreateRequest;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import org.junit.jupiter.api.Test;

class McpSecurityTest {
  @Test
  void credentialDiagnosticsAreRedactedWithoutChangingJsonInput() {
    McpCreateRequest request =
        new McpCreateRequest("operation", "连接", "profile", "secret-value", null, "bearer");
    McpConnectionData connection =
        McpConnectionData.builder()
            .id("id")
            .ownerId("owner")
            .name("连接")
            .profile("profile")
            .credential("encrypted-value")
            .catalog("[]")
            .revision(1)
            .testedAt(null)
            .errorCode(null)
            .revokedAt(null)
            .fingerprint("fingerprint")
            .build();

    assertThat(request.toString()).doesNotContain("secret-value").contains("<redacted>");
    assertThat(connection.toString()).doesNotContain("encrypted-value").contains("<redacted>");
    String json = JsonUtils.toJson(request);
    assertThat(json).contains("\"credential\":\"secret-value\"");
    assertThat(JsonUtils.fromJson(json, McpCreateRequest.class)).isEqualTo(request);
  }

  @Test
  void authenticatedEncryptionIsRandomizedOwnerAndConnectionBound() {
    var cipher =
        new McpCredentialCipher(
            java.util.Map.of("v1", java.util.Base64.getEncoder().encodeToString(new byte[32])),
            "v1");
    String a = cipher.encrypt("alice", "connection", "private-value"),
        b = cipher.encrypt("alice", "connection", "private-value");
    assertThat(a).doesNotContain("private-value").isNotEqualTo(b);
    assertThat(cipher.decrypt("alice", "connection", a)).isEqualTo("private-value");
    assertThatThrownBy(() -> cipher.decrypt("bob", "connection", a))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> cipher.decrypt("alice", "other", a))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void deploymentTargetsCannotContainCredentialsQueryFragmentsOrPrivateNetworks() {
    for (String value :
        java.util.List.of(
            "http://example.com/mcp",
            "https://a:b@example.com/mcp",
            "https://example.com/mcp?token=x",
            "https://169.254.169.254/mcp",
            "https://127.0.0.1/mcp",
            "https://[::1]/mcp",
            "https://192.0.2.1/mcp",
            "https://198.51.100.1/mcp",
            "https://203.0.113.1/mcp",
            "https://[64:ff9b::1]/mcp",
            "https://[2001::1]/mcp",
            "https://[2002::1]/mcp",
            "https://[2001:db8::1]/mcp",
            "https://[fd00::1]/mcp",
            "https://[3fff::1]/mcp",
            "https://example.com/mcp#fragment")) {
      assertThatThrownBy(() -> McpEndpointPolicy.validate(value, false))
          .isInstanceOf(BusinessException.class);
      assertThatThrownBy(() -> McpEndpointPolicy.validateTargetWithoutDns(value, false))
          .isInstanceOf(BusinessException.class);
    }
    assertThat(McpEndpointPolicy.parse("https://proxy.example.com", false).getHost())
        .isEqualTo("proxy.example.com");
    assertThat(
            McpEndpointPolicy.validateTargetWithoutDns(
                    "https://raw.githubusercontent.com/org/repo/main/SKILL.md", false)
                .getHost())
        .isEqualTo("raw.githubusercontent.com");
    assertThat(McpEndpointPolicy.validate("http://127.0.0.1:12345/mcp", true).getHost())
        .isEqualTo("127.0.0.1");
  }
}
