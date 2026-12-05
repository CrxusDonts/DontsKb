package com.donts.backend.agent.infrastructure.engine.observability;

import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.Locale;
import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** Langfuse Cloud OpenTelemetry OTLP/HTTP 导出配置属性；所有密钥字段禁止明文打印。 */
@Getter
@Setter
@ConfigurationProperties(prefix = "backend.agent.langfuse")
public class LangfuseTracingProperties {
  /** OTLP 追踪路径前缀。 */
  private static final String OTLP_BASE_PATH = "/api/public/otel";

  /** OTLP 追踪完整相对路径。 */
  private static final String OTLP_TRACES_PATH = "/api/public/otel/v1/traces";

  /** 仅当显式放行本机测试时允许的 IPv4 回环主机。 */
  private static final String LOOPBACK_V4 = "127.0.0.1";

  /** 仅当显式放行本机测试时允许的 IPv6 回环主机。 */
  private static final String LOOPBACK_V6 = "::1";

  /** 仅当显式放行本机测试时允许的带方括号 IPv6 回环主机。 */
  private static final String LOOPBACK_V6_BRACKETED = "[::1]";

  /** 显式开关；为 null 时在基础地址与双密钥齐全后自动启用，为 false 时强制关闭。 */
  private Boolean enabled;

  /** Langfuse Cloud 基础地址或完整 OTLP 追踪地址。 */
  private String baseUrl = "";

  /** Langfuse 项目公钥（pk-lf-...）。 */
  private String publicKey = "";

  /** Langfuse 项目私钥（sk-lf-...），禁止写入日志。 */
  private String secretKey = "";

  /** 可选环境标识（写入 langfuse.environment，如 local / production）。 */
  private String environment = "";

  /** 单次 OTLP HTTP 导出超时时长。 */
  private Duration exportTimeout = Duration.ofSeconds(10);

  /** BatchSpanProcessor 批量刷新间隔。 */
  private Duration scheduleDelay = Duration.ofSeconds(2);

  /** BatchSpanProcessor 内存有界队列上限。 */
  private int maxQueueSize = 2048;

  /** 单次批量导出的最大 Span 数量。 */
  private int maxExportBatchSize = 64;

  /**
   * 判断当前配置是否满足启用条件。
   *
   * @return 显式未关闭且基础地址与双密钥均非空时返回 true
   */
  public boolean isActive() {
    if (Boolean.FALSE.equals(enabled)) {
      return false;
    }
    return hasText(baseUrl) && hasText(publicKey) && hasText(secretKey);
  }

  /**
   * 校验并归一化 Langfuse OTLP/HTTP 追踪端点。
   *
   * @param allowLoopbackHttp 是否允许测试期连接本机回环明文 HTTP
   * @return 规范化的 {@code .../api/public/otel/v1/traces} 端点地址
   */
  public String resolvedTracesEndpoint(boolean allowLoopbackHttp) {
    if (!hasText(baseUrl)) {
      throw new IllegalArgumentException("Langfuse baseUrl must not be blank");
    }
    URI parsed = parseUri(baseUrl.strip());
    validateSchemeAndHost(parsed, allowLoopbackHttp);
    String path = normalizePath(parsed.getPath());
    try {
      return new URI(
              parsed.getScheme().toLowerCase(Locale.ROOT),
              null,
              parsed.getHost(),
              parsed.getPort(),
              path,
              null,
              null)
          .toString();
    } catch (URISyntaxException invalid) {
      throw new IllegalArgumentException("Invalid Langfuse baseUrl", invalid);
    }
  }

  /**
   * 生成 Langfuse OTLP 所需的 HTTP Basic 鉴权头值。
   *
   * @return {@code Basic <base64(publicKey:secretKey)>}
   */
  public String basicAuthHeaderValue() {
    String raw = safeTrim(publicKey) + ":" + safeTrim(secretKey);
    return "Basic " + Base64.getEncoder().encodeToString(raw.getBytes(StandardCharsets.UTF_8));
  }

  /**
   * 返回归一化后的环境标识；未配置时返回 null。
   *
   * @return 非空环境标识或 null
   */
  public String effectiveEnvironment() {
    return hasText(environment) ? environment.strip() : null;
  }

  /**
   * 返回脱敏后的配置摘要，避免私钥意外进入日志。
   *
   * @return 不含私钥的配置描述
   */
  @Override
  public String toString() {
    return "LangfuseTracingProperties{"
        + "enabled="
        + enabled
        + ", baseUrl='"
        + safeTrim(baseUrl)
        + '\''
        + ", publicKey='"
        + safeTrim(publicKey)
        + '\''
        + ", secretKey='"
        + (hasText(secretKey) ? "[redacted]" : "")
        + '\''
        + ", environment='"
        + safeTrim(environment)
        + '\''
        + '}';
  }

  private static URI parseUri(String value) {
    try {
      URI uri = new URI(value);
      if (uri.getScheme() == null || uri.getHost() == null || uri.getRawUserInfo() != null) {
        throw new IllegalArgumentException(
            "Langfuse baseUrl requires scheme and host without userinfo");
      }
      if (uri.getRawQuery() != null || uri.getRawFragment() != null) {
        throw new IllegalArgumentException("Langfuse baseUrl must not contain query or fragment");
      }
      return uri;
    } catch (URISyntaxException invalid) {
      throw new IllegalArgumentException("Malformed Langfuse baseUrl", invalid);
    }
  }

  private static void validateSchemeAndHost(URI uri, boolean allowLoopbackHttp) {
    String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
    if ("https".equals(scheme)) {
      return;
    }
    if ("http".equals(scheme) && allowLoopbackHttp && isLoopbackHost(uri.getHost())) {
      return;
    }
    throw new IllegalArgumentException("Langfuse baseUrl requires https scheme");
  }

  private static boolean isLoopbackHost(String host) {
    return LOOPBACK_V4.equals(host)
        || LOOPBACK_V6.equals(host)
        || LOOPBACK_V6_BRACKETED.equals(host);
  }

  private static String normalizePath(String rawPath) {
    String trimmed = rawPath == null ? "" : rawPath.strip();
    while (trimmed.endsWith("/")) {
      trimmed = trimmed.substring(0, trimmed.length() - 1);
    }
    if (trimmed.endsWith(OTLP_TRACES_PATH)) {
      return trimmed;
    }
    if (trimmed.endsWith(OTLP_BASE_PATH)) {
      return trimmed + "/v1/traces";
    }
    return trimmed + OTLP_TRACES_PATH;
  }

  private static boolean hasText(String value) {
    return value != null && !value.isBlank();
  }

  private static String safeTrim(String value) {
    return value == null ? "" : value.strip();
  }
}
