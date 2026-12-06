package com.donts.backend.common.net;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * 已校验并规范化的出站 HTTP 代理配置，屏蔽敏感代理令牌输出。
 *
 * @param endpointUrl 规范化后的代理基础地址（不含末尾斜杠）
 * @param bearerToken 访问代理所需的 Bearer 访问密钥
 */
public record OutboundProxyConfig(String endpointUrl, String bearerToken) {
  /** 通用 API 转发端点 {@code /proxy} 使用的独立代理鉴权请求头（避免与上游 Authorization 冲突）。 */
  public static final String PROXY_AUTH_HEADER = "X-Proxy-Authorization";

  /** 官方 OpenAI API 精确主机名（仅官方域名允许走专用 OpenAI 出站代理，不含兼容风格第三方地址）。 */
  public static final String OPENAI_API_HOST = "api.openai.com";

  /** 网页与归档抓取端点 {@code /fetch} 的查询前缀。 */
  private static final String FETCH_PATH_PREFIX = "/fetch?url=";

  /** 通用 HTTPS API 转发端点 {@code /proxy} 的查询前缀。 */
  private static final String PROXY_PATH_PREFIX = "/proxy?url=";

  /** 官方 OpenAI 路径中继端点 {@code /openai} 前缀（适配 OpenAI SDK 基础地址拼接）。 */
  private static final String OPENAI_PATH_PREFIX = "/openai";

  /** 校验代理端点格式与令牌合法性并规范化存储值。 */
  public OutboundProxyConfig {
    endpointUrl = OutboundTargetPolicy.normalizeBaseEndpoint(endpointUrl, true);
    if (bearerToken == null || bearerToken.isBlank()) {
      throw new IllegalArgumentException("Outbound proxy bearer token must not be blank");
    }
    String stripped = bearerToken.strip();
    if (stripped.codePoints().anyMatch(Character::isISOControl)) {
      throw new IllegalArgumentException("Outbound proxy bearer token contains control characters");
    }
    bearerToken = stripped;
  }

  /** 判断指定端点是否为官方 OpenAI HTTPS 入口（精确主机名 {@code api.openai.com} 且默认 443 端口）。 */
  public static boolean isOfficialOpenAiEndpoint(String rawUrl) {
    if (rawUrl == null || rawUrl.isBlank()) {
      return false;
    }
    try {
      return isOfficialOpenAiUri(URI.create(rawUrl.strip()));
    } catch (IllegalArgumentException invalid) {
      return false;
    }
  }

  /** 判断指定 URI 是否为官方 OpenAI HTTPS 入口（精确主机名 {@code api.openai.com} 且默认 443 端口）。 */
  public static boolean isOfficialOpenAiUri(URI uri) {
    if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) {
      return false;
    }
    String rawHost = uri.getHost();
    if (rawHost == null || rawHost.isBlank()) {
      return false;
    }
    String normalizedHost = rawHost.toLowerCase(Locale.ROOT);
    if (normalizedHost.endsWith(".")) {
      normalizedHost = normalizedHost.substring(0, normalizedHost.length() - 1);
    }
    int port = uri.getPort();
    return OPENAI_API_HOST.equals(normalizedHost) && (port == -1 || port == 443);
  }

  /** 返回规范化后的代理根 URI。 */
  public URI endpointUri() {
    return URI.create(endpointUrl);
  }

  /** 当前代理端点是否为显式测试用的本机回环 HTTP 地址。 */
  public boolean isLoopbackHttp() {
    return "http".equalsIgnoreCase(endpointUri().getScheme());
  }

  /** 返回完整的 {@code Bearer <token>} 请求头值。 */
  public String bearerHeaderValue() {
    return "Bearer " + bearerToken;
  }

  /** 构造通过 {@code /fetch} 端点抓取公开网页或归档的完整代理请求 URI。 */
  public URI fetchUri(String targetUrl) {
    return buildTargetUri(FETCH_PATH_PREFIX, targetUrl);
  }

  /** 构造通过 {@code /proxy} 端点转发外部 HTTPS API 请求的完整代理请求 URI。 */
  public URI proxyUri(String targetUrl) {
    return buildTargetUri(PROXY_PATH_PREFIX, targetUrl);
  }

  /** 构造通过 {@code /openai} 路径中继官方 OpenAI API 的代理基础 URI。 */
  public URI openaiUri(String rawPath) {
    String normalizedPath = rawPath == null ? "" : rawPath.strip().replaceAll("/+$", "");
    if (!normalizedPath.isEmpty() && !normalizedPath.startsWith("/")) {
      normalizedPath = "/" + normalizedPath;
    }
    if (normalizedPath.startsWith("//")
        || normalizedPath
            .codePoints()
            .anyMatch(c -> Character.isISOControl(c) || Character.isWhitespace(c))) {
      throw new IllegalArgumentException("OpenAI proxy path is invalid");
    }
    return URI.create(endpointUrl + OPENAI_PATH_PREFIX + normalizedPath);
  }

  private URI buildTargetUri(String pathAndQueryPrefix, String targetUrl) {
    if (targetUrl == null || targetUrl.isBlank()) {
      throw new IllegalArgumentException("Proxy target URL must not be blank");
    }
    String encoded = URLEncoder.encode(targetUrl, StandardCharsets.UTF_8).replace("+", "%20");
    return URI.create(endpointUrl + pathAndQueryPrefix + encoded);
  }

  @Override
  public String toString() {
    return "OutboundProxyConfig[endpointUrl=" + endpointUrl + ", bearerToken=***]";
  }
}
