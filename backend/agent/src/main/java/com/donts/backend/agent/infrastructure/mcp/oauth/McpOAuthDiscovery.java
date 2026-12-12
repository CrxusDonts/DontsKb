package com.donts.backend.agent.infrastructure.mcp.oauth;

import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.agent.infrastructure.mcp.McpProperties;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.OAuthClient;
import com.donts.backend.agent.infrastructure.mcp.transport.BoundedMcpHttpClient;
import com.donts.backend.agent.infrastructure.mcp.transport.McpEndpointPolicy;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** MCP protected-resource and OAuth authorization-server discovery. */
@Component
@RequiredArgsConstructor
public class McpOAuthDiscovery {
  /** GitHub authorization-server identity as advertised by the official MCP resource. */
  public static final String GITHUB_ISSUER = "https://github.com/login/oauth";

  /** Public callback served through the application's API ingress. */
  public static final String CALLBACK = "/api/v1/agent/mcp/oauth/callback";

  /** RFC 9728 challenge parameter, never sent back to a resource as a credential. */
  private static final Pattern RESOURCE_METADATA =
      Pattern.compile("(?i)\\bresource_metadata=\"([^\"\\r\\n]+)\"");

  /** Deployment-registered clients. */
  private final McpProperties properties;

  public static boolean available(McpProperties properties, String profile) {
    if (callback(properties) == null) {
      return false;
    }
    return properties.getOauth().getClients().values().stream()
        .anyMatch(
            client ->
                validClient(client, profile)
                    && (McpGateway.GITHUB.equals(profile)
                        || client.getResource() != null && !client.getResource().isBlank()));
  }

  private static boolean validClient(OAuthClient client, String profile) {
    if (client.getIssuer() == null
        || client.getIssuer().isBlank()
        || client.getClientId() == null
        || client.getClientId().isBlank()) {
      return false;
    }
    if (McpGateway.GITHUB.equals(profile)) {
      return GITHUB_ISSUER.equals(client.getIssuer())
          && client.getClientSecret() != null
          && !client.getClientSecret().isBlank();
    }
    return !GITHUB_ISSUER.equals(client.getIssuer());
  }

  private static boolean registered(
      OAuthClient client, String issuer, String profile, URI resource) {
    return issuer.equals(client.getIssuer())
        && validClient(client, profile)
        && (McpGateway.GITHUB.equals(profile)
            || resource.toASCIIString().equals(client.getResource()));
  }

  public OAuthClient client(String issuer, String profile, URI resource) {
    return properties.getOauth().getClients().values().stream()
        .filter(client -> registered(client, issuer, profile, resource))
        .findFirst()
        .orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
  }

  public static URI callback(McpProperties properties) {
    try {
      URI uri =
          McpEndpointPolicy.validateTargetWithoutDns(properties.getOauth().getCallbackUrl(), false);
      return CALLBACK.equals(uri.getRawPath()) ? uri : null;
    } catch (RuntimeException invalid) {
      return null;
    }
  }

  AuthorizationServer discover(URI resource, String profile) {
    HttpRequest.Builder initializeRequest =
        HttpRequest.newBuilder(resource)
            .header("Accept", "application/json, text/event-stream")
            .header("Content-Type", "application/json")
            .POST(
                HttpRequest.BodyPublishers.ofString(
                    "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{\"protocolVersion\":\"2025-06-18\",\"capabilities\":{},\"clientInfo\":{\"name\":\"DontsApp\",\"version\":\"1\"}}}"));
    HttpResponse<String> challenge = request(resource, initializeRequest);
    if (challenge.statusCode() != 401) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String base = origin(resource);
    Matcher hint =
        RESOURCE_METADATA.matcher(challenge.headers().firstValue("WWW-Authenticate").orElse(""));
    URI metadata =
        hint.find()
            ? requiredEndpoint(hint.group(1), resource)
            : URI.create(base + "/.well-known/oauth-protected-resource" + resource.getRawPath());
    Map<?, ?> protectedResource = get(metadata);
    if (!resource.toASCIIString().equals(text(protectedResource, "resource"))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    for (String issuer : textList(protectedResource, "authorization_servers")) {
      if (McpGateway.GITHUB.equals(profile) && !GITHUB_ISSUER.equals(issuer)) {
        continue;
      }
      if (properties.getOauth().getClients().values().stream()
          .anyMatch(registered -> registered(registered, issuer, profile, resource))) {
        return metadata(issuer);
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }

  private AuthorizationServer metadata(String issuer) {
    URI authority = McpEndpointPolicy.validateTargetWithoutDns(issuer, false);
    String prefix = origin(authority) + "/.well-known/oauth-authorization-server";
    Map<?, ?> metadata = get(URI.create(prefix + authority.getRawPath()));
    if (!issuer.equals(text(metadata, "issuer"))
        || !textList(metadata, "code_challenge_methods_supported").contains("S256")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    URI authorization = requiredEndpoint(text(metadata, "authorization_endpoint"), authority);
    URI token = requiredEndpoint(text(metadata, "token_endpoint"), authority);
    List<String> methods = textList(metadata, "token_endpoint_auth_methods_supported");
    return new AuthorizationServer(issuer, authorization, token, methods);
  }

  private static List<String> textList(Map<?, ?> value, String field) {
    if (!(value.get(field) instanceof List<?> list)) {
      return List.of();
    }
    return list.stream().filter(String.class::isInstance).map(String.class::cast).toList();
  }

  static URI requiredEndpoint(String endpoint, URI origin) {
    URI uri = McpEndpointPolicy.validateTargetWithoutDns(endpoint, false);
    if (!Objects.equals(origin.getScheme(), uri.getScheme())
        || !Objects.equals(origin.getHost(), uri.getHost())
        || origin.getPort() != uri.getPort()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return uri;
  }

  private static String origin(URI uri) {
    return uri.getScheme() + "://" + uri.getRawAuthority();
  }

  private static Map<?, ?> get(URI uri) {
    HttpRequest.Builder getMetadata =
        HttpRequest.newBuilder(uri).header("Accept", "application/json").GET();
    HttpResponse<String> response = request(uri, getMetadata);
    return responseJson(response);
  }

  static Map<?, ?> responseJson(HttpResponse<String> response) {
    if (response.statusCode() != 200) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return responseBody(response);
  }

  static Map<?, ?> responseBody(HttpResponse<String> response) {
    try {
      Map<?, ?> map = JsonUtils.fromJson(response.body(), Map.class);
      if (map == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      return map;
    } catch (RuntimeException malformed) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
  }

  HttpResponse<String> exchange(URI uri, HttpRequest.Builder request) {
    return request(uri, request);
  }

  static HttpResponse<String> request(URI uri, HttpRequest.Builder request) {
    HttpClient.Builder builder = BoundedMcpHttpClient.builder(uri, false);
    try {
      HttpRequest outgoing = request.timeout(Duration.ofSeconds(10)).build();
      HttpClient client = builder.build();
      return client.send(outgoing, HttpResponse.BodyHandlers.ofString());
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    } catch (IOException | RuntimeException failure) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    } finally {
      BoundedMcpHttpClient.release(builder);
    }
  }

  static String form(Map<String, String> values) {
    return values.entrySet().stream()
        .map(entry -> encode(entry.getKey()) + "=" + encode(entry.getValue()))
        .collect(Collectors.joining("&"));
  }

  static String encode(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8);
  }

  static String text(Map<?, ?> value, String field) {
    return value.get(field) instanceof String text ? text : "";
  }
}
