package com.donts.backend.agent.infrastructure.mcp.oauth;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpOAuthStart;
import com.donts.backend.agent.application.mcp.port.McpOAuth;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.agent.infrastructure.mcp.McpProperties;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.OAuthClient;
import com.donts.backend.agent.infrastructure.mcp.credential.McpCredentialCipher;
import com.donts.backend.agent.infrastructure.mcp.transport.McpEndpointPolicy;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpOAuthPending;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpOAuthStates;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpOAuthTokens;
import com.donts.backend.agent.infrastructure.persistence.mcp.MybatisMcpConnectionStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Authorization-code + S256 PKCE using operator-registered OAuth applications. */
@Service
@RequiredArgsConstructor
public class McpOAuthAuthorization implements McpOAuth {
  /** Short validity of the browser authorization attempt. */
  private static final Duration STATE_TTL = Duration.ofMinutes(10);

  /** Public registration token authentication. */
  private static final String AUTH_NONE = "none";

  /** Confidential registration with HTTP Basic. */
  private static final String AUTH_BASIC = "client_secret_basic";

  /** Confidential registration with form credentials. */
  private static final String AUTH_POST = "client_secret_post";

  /** OAuth client identifier parameter. */
  private static final String CLIENT_ID = "client_id";

  /** OAuth refresh grant and token parameter. */
  private static final String REFRESH_TOKEN = "refresh_token";

  /** RFC 8707 resource indicator. */
  private static final String RESOURCE = "resource";

  /** Unpredictable state and verifier generation. */
  private static final List<String> AUTH_METHODS = List.of(AUTH_NONE, AUTH_BASIC, AUTH_POST);

  /** Entropy for authorization state and verifier. */
  private static final SecureRandom RANDOM = new SecureRandom();

  /** Registered configuration and encryption keys. */
  private final McpProperties properties;

  /** Discovers and verifies the authorization metadata before issuing any browser request. */
  private final McpOAuthDiscovery discovery;

  /** Atomically consumes browser state and commits credentials with a connection revision check. */
  private final McpOAuthStates states;

  /** Checks the initiating account's device session before committing credentials. */
  private final ExecutionIdentity identity;

  @Override
  public McpOAuthStart start(SessionReference session, String id) {
    requireActive(session);
    McpConnectionData connection = states.connection(session.ownerId(), id);
    URI callback = configuredCallback();
    if (!McpOAuthDiscovery.available(properties, connection.profile())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    URI endpoint = McpEndpointPolicy.validateTargetWithoutDns(resourceEndpoint(connection), false);
    AuthorizationServer server = discovery.discover(endpoint, connection.profile());
    OAuthClient client = discovery.client(server.issuer(), connection.profile(), endpoint);
    String method = authMethod(client, connection.profile());
    if (!server.methods().isEmpty() && !server.methods().contains(method)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String state = nonce();
    String verifier = nonce();
    String protectedVerifier = cipher().encrypt(session.ownerId(), connection.id(), verifier);
    Instant expiration = Instant.now().plus(STATE_TTL);
    McpOAuthPending pending =
        McpOAuthPending.builder()
            .stateHash(MybatisMcpConnectionStore.hash(state))
            .ownerId(session.ownerId())
            .connectionId(connection.id())
            .sessionDigest(session.digest())
            .revision(connection.revision() + 1)
            .issuer(server.issuer())
            .tokenEndpoint(server.token().toASCIIString())
            .verifierCiphertext(protectedVerifier)
            .expiresAt(expiration)
            .build();
    requireActive(session);
    states.save(pending);
    Map<String, String> query = new LinkedHashMap<>();
    query.put("response_type", "code");
    query.put(CLIENT_ID, client.getClientId());
    query.put("redirect_uri", callback.toASCIIString());
    query.put("state", state);
    query.put("code_challenge", challenge(verifier));
    query.put("code_challenge_method", "S256");
    if (!McpGateway.GITHUB.equals(connection.profile())) {
      query.put(RESOURCE, endpoint.toASCIIString());
    }
    if (client.getScopes() != null && !client.getScopes().isBlank()) {
      query.put("scope", client.getScopes());
    }
    return new McpOAuthStart(
        server.authorization() + "?" + McpOAuthDiscovery.form(query), expiration);
  }

  @Override
  public void callback(String state, String code, String issuer, String denied) {
    if (state == null || !state.matches("[a-zA-Z0-9_-]{43}")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    McpOAuthPending pending = states.consume(MybatisMcpConnectionStore.hash(state));
    if (pending == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try {
      finishCallback(pending, code, issuer, denied);
    } finally {
      states.release(pending);
    }
  }

  private void finishCallback(McpOAuthPending pending, String code, String issuer, String denied) {
    if (denied != null
        || code == null
        || code.isBlank()
        || code.length() > 2048
        || issuer != null && !issuer.equals(pending.issuer())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    SessionReference session = new SessionReference(pending.ownerId(), pending.sessionDigest());
    requireActive(session);
    McpConnectionData connection = states.connection(session.ownerId(), pending.connectionId());
    if (connection.revision() != pending.revision()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    URI resource = McpEndpointPolicy.validateTargetWithoutDns(resourceEndpoint(connection), false);
    OAuthClient client = discovery.client(pending.issuer(), connection.profile(), resource);
    Map<?, ?> reply = exchange(pending, connection, client, code);
    McpOAuthTokens tokens = encryptedTokens(connection, reply, null);
    requireActive(session);
    states.complete(pending, tokens);
  }

  public McpConnectionData refreshIfNeeded(McpConnectionData connection) {
    if (!needsRefresh(connection)) {
      return connection;
    }
    if (TransactionSynchronizationManager.isActualTransactionActive()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    String nonce = UUID.randomUUID().toString();
    // One database claim covers all application replicas. A short concurrent wait never sends a
    // second request.
    for (int attempt = 0; attempt < 10; attempt++) {
      McpConnectionData current = states.connection(connection.ownerId(), connection.id());
      if (!needsRefresh(current)) {
        return current;
      }
      if (states.claimRefresh(current, nonce)) {
        refreshClaimed(current, nonce);
        return states.connection(connection.ownerId(), connection.id());
      }
      try {
        Thread.sleep(Duration.ofMillis(150));
      } catch (InterruptedException interrupted) {
        Thread.currentThread().interrupt();
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
    }
    throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
  }

  private static boolean needsRefresh(McpConnectionData connection) {
    return "oauth".equals(connection.authMode())
        && connection.refreshCredential() != null
        && connection.credentialExpiresAt() != null
        && !connection.credentialExpiresAt().isAfter(Instant.now());
  }

  private void refreshClaimed(McpConnectionData connection, String nonce) {
    boolean invalidGrant = false;
    try {
      URI resource =
          McpEndpointPolicy.validateTargetWithoutDns(resourceEndpoint(connection), false);
      OAuthClient client =
          discovery.client(connection.oauthIssuer(), connection.profile(), resource);
      URI issuer = McpEndpointPolicy.validateTargetWithoutDns(connection.oauthIssuer(), false);
      URI endpoint = McpOAuthDiscovery.requiredEndpoint(connection.oauthTokenEndpoint(), issuer);
      String refreshToken =
          cipher().decrypt(connection.ownerId(), connection.id(), connection.refreshCredential());
      Map<String, String> fields = tokenFields(connection, client, REFRESH_TOKEN);
      fields.put(REFRESH_TOKEN, refreshToken);
      HttpResponse<String> response = tokenRequest(endpoint, client, connection.profile(), fields);
      if (invalidRefresh(response)) {
        invalidGrant = true;
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      Map<?, ?> reply = McpOAuthDiscovery.responseJson(response);
      McpOAuthTokens tokens = encryptedTokens(connection, reply, connection.refreshCredential());
      states.completeRefresh(connection, nonce, tokens);
    } finally {
      states.releaseRefresh(connection, nonce, invalidGrant);
    }
  }

  private static boolean invalidRefresh(HttpResponse<String> response) {
    if (response.statusCode() != 200 && response.statusCode() != 400) {
      return false;
    }
    String code = McpOAuthDiscovery.text(McpOAuthDiscovery.responseBody(response), "error");
    return "invalid_grant".equals(code) || "bad_refresh_token".equals(code);
  }

  private McpOAuthTokens encryptedTokens(
      McpConnectionData connection, Map<?, ?> reply, String priorRefreshCiphertext) {
    String access = McpOAuthDiscovery.text(reply, "access_token");
    String refresh = McpOAuthDiscovery.text(reply, REFRESH_TOKEN);
    if (!McpOAuthDiscovery.text(reply, "token_type").equalsIgnoreCase("Bearer")
        || !validToken(access)
        || !refresh.isEmpty() && !validToken(refresh)) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    long seconds = expirySeconds(reply.get("expires_in"));
    Instant expiration =
        seconds >= 0 ? Instant.now().plusSeconds(Math.min(seconds, 365L * 24 * 3600)) : null;
    String accessCiphertext = cipher().encrypt(connection.ownerId(), connection.id(), access);
    String refreshCiphertext =
        refresh.isEmpty()
            ? priorRefreshCiphertext
            : cipher().encrypt(connection.ownerId(), connection.id(), refresh);
    return new McpOAuthTokens(accessCiphertext, refreshCiphertext, expiration);
  }

  private static long expirySeconds(Object value) {
    if (value instanceof Number number) {
      return number.longValue();
    }
    try {
      return value instanceof String text ? Long.parseLong(text) : -1;
    } catch (NumberFormatException malformed) {
      return -1;
    }
  }

  private static boolean validToken(String token) {
    return !token.isBlank()
        && token.length() <= 4096
        && token.chars().noneMatch(c -> c < 33 || c > 126);
  }

  private Map<?, ?> exchange(
      McpOAuthPending pending, McpConnectionData connection, OAuthClient client, String code) {
    URI issuer = McpEndpointPolicy.validateTargetWithoutDns(pending.issuer(), false);
    URI token = McpOAuthDiscovery.requiredEndpoint(pending.tokenEndpoint(), issuer);
    Map<String, String> fields = tokenFields(connection, client, "authorization_code");
    fields.put("code", code);
    fields.put("redirect_uri", configuredCallback().toASCIIString());
    fields.put(
        "code_verifier",
        cipher().decrypt(pending.ownerId(), pending.connectionId(), pending.verifierCiphertext()));
    return McpOAuthDiscovery.responseJson(
        tokenRequest(token, client, connection.profile(), fields));
  }

  private Map<String, String> tokenFields(
      McpConnectionData connection, OAuthClient client, String grant) {
    Map<String, String> fields = new LinkedHashMap<>();
    fields.put("grant_type", grant);
    fields.put(CLIENT_ID, client.getClientId());
    if (!McpGateway.GITHUB.equals(connection.profile())) {
      fields.put(RESOURCE, resourceEndpoint(connection));
    }
    return fields;
  }

  private HttpResponse<String> tokenRequest(
      URI token, OAuthClient client, String profile, Map<String, String> fields) {
    String method = authMethod(client, profile);
    HttpRequest.Builder request =
        HttpRequest.newBuilder(token)
            .header("Accept", "application/json")
            .header("Content-Type", "application/x-www-form-urlencoded");
    if (AUTH_BASIC.equals(method)) {
      String basic =
          McpOAuthDiscovery.encode(client.getClientId())
              + ":"
              + McpOAuthDiscovery.encode(client.getClientSecret());
      request.header(
          "Authorization",
          "Basic " + Base64.getEncoder().encodeToString(basic.getBytes(StandardCharsets.US_ASCII)));
      fields.remove(CLIENT_ID);
    } else if (AUTH_POST.equals(method)) {
      fields.put("client_secret", client.getClientSecret());
    }
    request.POST(HttpRequest.BodyPublishers.ofString(McpOAuthDiscovery.form(fields)));
    return discovery.exchange(token, request);
  }

  private static String authMethod(OAuthClient client, String profile) {
    boolean secret = client.getClientSecret() != null && !client.getClientSecret().isBlank();
    String method = client.getTokenAuthMethod();
    if (method == null || method.isBlank()) {
      if (!secret) {
        return AUTH_NONE;
      }
      return McpGateway.GITHUB.equals(profile) ? AUTH_POST : AUTH_BASIC;
    }
    if (!AUTH_METHODS.contains(method) || secret == AUTH_NONE.equals(method)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return method;
  }

  private String resourceEndpoint(McpConnectionData connection) {
    if (McpGateway.GITHUB.equals(connection.profile())) {
      return McpGateway.GITHUB_ENDPOINT;
    }
    if (connection.endpoint() != null) {
      return connection.endpoint();
    }
    McpProperties.Profile profile = properties.getProfiles().get(connection.profile());
    if (profile == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return profile.getUrl();
  }

  private URI configuredCallback() {
    URI callback = McpOAuthDiscovery.callback(properties);
    if (callback == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return callback;
  }

  private void requireActive(SessionReference session) {
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  }

  private McpCredentialCipher cipher() {
    return new McpCredentialCipher(properties.getMasterKeys(), properties.getKeyVersion());
  }

  private static String nonce() {
    byte[] bytes = new byte[32];
    RANDOM.nextBytes(bytes);
    return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
  }

  static String challenge(String verifier) {
    try {
      byte[] hash =
          MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII));
      return Base64.getUrlEncoder().withoutPadding().encodeToString(hash);
    } catch (NoSuchAlgorithmException unavailable) {
      throw new IllegalStateException(unavailable);
    }
  }
}
