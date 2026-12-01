package com.donts.backend.agent.infrastructure.mcp.oauth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.agent.infrastructure.mcp.McpProperties;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.OAuthClient;
import com.donts.backend.agent.infrastructure.mcp.credential.McpCredentialCipher;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpOAuthPending;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpOAuthStates;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpOAuthTokens;
import com.donts.backend.agent.infrastructure.persistence.mcp.MybatisMcpConnectionStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class McpOAuthAuthorizationTest {
  @Test
  void pkceS256MatchesRfc7636Vector() {
    assertThat(McpOAuthAuthorization.challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"))
        .isEqualTo("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  }

  @Test
  void githubRegistrationCannotAuthorizeAnArbitraryCustomResource() {
    McpProperties config = properties();
    McpOAuthDiscovery discovery = new McpOAuthDiscovery(config);
    assertThat(McpOAuthDiscovery.available(config, "github")).isTrue();
    assertThat(McpOAuthDiscovery.available(config, "custom")).isFalse();
    assertThatThrownBy(
            () ->
                discovery.client(
                    McpOAuthDiscovery.GITHUB_ISSUER,
                    "custom",
                    URI.create("https://mcp.example.com/mcp")))
        .isInstanceOf(BusinessException.class);
    assertThat(McpOAuthDiscovery.available(new McpProperties(), "github")).isFalse();
  }

  @Test
  void startPersistentlyBindsStateAndVerifierToTheTrustedDeviceAndCallbackRejectsReplays() {
    McpProperties config = properties();
    McpOAuthDiscovery discovery = mock(McpOAuthDiscovery.class);
    McpOAuthStates states = mock(McpOAuthStates.class);
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    var authorization = new McpOAuthAuthorization(config, discovery, states, identity);
    var session = new SessionReference("owner", "device");
    var connection =
        McpConnectionData.builder().id("connection").profile("github").revision(3).build();
    URI resource = URI.create(McpGateway.GITHUB_ENDPOINT);
    when(identity.isActive(session)).thenReturn(true);
    when(states.connection("owner", "connection")).thenReturn(connection);
    when(discovery.client(McpOAuthDiscovery.GITHUB_ISSUER, "github", resource))
        .thenReturn(config.getOauth().getClients().get("github"));
    var server =
        new AuthorizationServer(
            McpOAuthDiscovery.GITHUB_ISSUER,
            URI.create("https://github.com/login/oauth/authorize"),
            URI.create("https://github.com/login/oauth/access_token"),
            List.of("client_secret_post"));
    when(discovery.discover(resource, "github")).thenReturn(server);
    var result = authorization.start(session, "connection");
    ArgumentCaptor<McpOAuthPending> pending = ArgumentCaptor.forClass(McpOAuthPending.class);
    verify(states).save(pending.capture());
    var record = pending.getValue();
    assertThat(record.ownerId()).isEqualTo("owner");
    assertThat(record.sessionDigest()).isEqualTo("device");
    assertThat(record.revision()).isEqualTo(4);
    String state =
        URI.create(result.authorizationUrl()).getQuery().split("state=")[1].split("&")[0];
    assertThat(record.stateHash()).isEqualTo(MybatisMcpConnectionStore.hash(state));
    var cipher = new McpCredentialCipher(config.getMasterKeys(), config.getKeyVersion());
    String verifier = cipher.decrypt("owner", "connection", record.verifierCiphertext());
    assertThat(result.authorizationUrl())
        .contains(McpOAuthAuthorization.challenge(verifier))
        .doesNotContain(verifier, "registered-secret");
    when(states.consume(record.stateHash())).thenReturn(record, (McpOAuthPending) null);
    assertThatThrownBy(() -> authorization.callback(state, "code", "https://other.example", null))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () -> authorization.callback(state, "code", McpOAuthDiscovery.GITHUB_ISSUER, null))
        .isInstanceOf(BusinessException.class);
    verify(states, never()).complete(any(), any());
  }

  @Test
  void rotatingRefreshIsCommittedAsEncryptedTokensForTheClaimedConnection() {
    McpProperties config = properties();
    McpOAuthDiscovery discovery = mock(McpOAuthDiscovery.class);
    McpOAuthStates states = mock(McpOAuthStates.class);
    var authorization =
        new McpOAuthAuthorization(config, discovery, states, mock(ExecutionIdentity.class));
    var cipher = new McpCredentialCipher(config.getMasterKeys(), config.getKeyVersion());
    URI resource = URI.create(McpGateway.GITHUB_ENDPOINT);
    URI token = URI.create("https://github.com/login/oauth/access_token");
    var expired =
        McpConnectionData.builder()
            .id("connection")
            .ownerId("owner")
            .profile("github")
            .authMode("oauth")
            .revision(3)
            .oauthIssuer(McpOAuthDiscovery.GITHUB_ISSUER)
            .oauthTokenEndpoint(token.toASCIIString())
            .credentialExpiresAt(Instant.now().minusSeconds(1))
            .refreshCredential(cipher.encrypt("owner", "connection", "prior-refresh"))
            .build();
    var current =
        McpConnectionData.builder()
            .id("connection")
            .ownerId("owner")
            .profile("github")
            .authMode("oauth")
            .revision(4)
            .build();
    when(states.connection("owner", "connection")).thenReturn(expired, current);
    when(states.claimRefresh(eq(expired), anyString())).thenReturn(true);
    when(discovery.client(McpOAuthDiscovery.GITHUB_ISSUER, "github", resource))
        .thenReturn(config.getOauth().getClients().get("github"));
    @SuppressWarnings("unchecked")
    HttpResponse<String> response = mock(HttpResponse.class);
    when(response.statusCode()).thenReturn(200);
    when(response.body())
        .thenReturn(
            """
        {"access_token":"new-access","refresh_token":"new-refresh","token_type":"bearer","expires_in":120}
        """);
    when(discovery.exchange(eq(token), any(HttpRequest.Builder.class))).thenReturn(response);
    assertThat(authorization.refreshIfNeeded(expired)).isEqualTo(current);
    ArgumentCaptor<McpOAuthTokens> tokens = ArgumentCaptor.forClass(McpOAuthTokens.class);
    verify(states).completeRefresh(eq(expired), anyString(), tokens.capture());
    assertThat(cipher.decrypt("owner", "connection", tokens.getValue().accessCiphertext()))
        .isEqualTo("new-access");
    assertThat(cipher.decrypt("owner", "connection", tokens.getValue().refreshCiphertext()))
        .isEqualTo("new-refresh");
    assertThat(tokens.getValue().expiresAt()).isAfter(Instant.now());
  }

  private static McpProperties properties() {
    McpProperties config = new McpProperties();
    config.setMasterKeys(Map.of("v1", Base64.getEncoder().encodeToString(new byte[32])));
    config.getOauth().setCallbackUrl("https://vault.example.com" + McpOAuthDiscovery.CALLBACK);
    OAuthClient github = new OAuthClient();
    github.setIssuer(McpOAuthDiscovery.GITHUB_ISSUER);
    github.setClientId("registered-client");
    github.setClientSecret("registered-secret");
    config.getOauth().setClients(Map.of("github", github));
    return config;
  }
}
