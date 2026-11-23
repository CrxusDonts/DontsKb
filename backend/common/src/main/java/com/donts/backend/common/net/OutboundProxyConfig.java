package com.donts.backend.common.net;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * 已校验并规范化的出站 HTTP 代理配置，屏蔽敏感代理令牌输出。
 *
 * @param endpointUrl 规范化后的代理基础地址（不含末尾斜杠）
 * @param bearerToken 访问代理所需的 Bearer 访问密钥
 */
public record OutboundProxyConfig(String endpointUrl, String bearerToken) {
  /** 通用 API 转发端点 `/proxy` 使用的独立代理鉴权请求头（避免与上游 Authorization 冲突）。 */
  public static final String PROXY_AUTH_HEADER = "X-Proxy-Authorization";

  /** 网页与归档抓取端点 `/fetch` 的查询前缀。 */
  private static final String FETCH_PATH_PREFIX = "/fetch?url=";

  /** 通用 HTTPS API 转发端点 `/proxy` 的查询前缀。 */
  private static final String PROXY_PATH_PREFIX = "/proxy?url=";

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

  /** 构造通过 {@code /proxy} 端点转发非模型外部 HTTPS API 请求的完整代理请求 URI。 */
  public URI proxyUri(String targetUrl) {
    return buildTargetUri(PROXY_PATH_PREFIX, targetUrl);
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
