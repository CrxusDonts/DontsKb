package com.donts.backend.agent.infrastructure.skill;

import com.donts.backend.agent.application.skill.SkillContentValidator;
import com.donts.backend.agent.application.skill.port.SkillUrlFetcher;
import com.donts.backend.agent.infrastructure.mcp.transport.McpEndpointPolicy;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.Socket;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.SchemePortResolver;
import org.apache.hc.client5.http.classic.methods.HttpGet;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.config.TlsConfig;
import org.apache.hc.client5.http.impl.DefaultSchemePortResolver;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClientBuilder;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.DefaultHttpClientConnectionOperator;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManager;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.client5.http.impl.routing.DefaultRoutePlanner;
import org.apache.hc.client5.http.io.HttpClientConnectionOperator;
import org.apache.hc.client5.http.ssl.TlsSocketStrategy;
import org.apache.hc.core5.http.ClassicHttpResponse;
import org.apache.hc.core5.http.config.Lookup;
import org.apache.hc.core5.http.config.RegistryBuilder;
import org.apache.hc.core5.http.io.SocketConfig;
import org.apache.hc.core5.io.CloseMode;
import org.apache.hc.core5.util.Timeout;
import org.springframework.stereotype.Component;

/**
 * 复用 McpEndpointPolicy 的 SSRF 防护与 DNS 固定连接抓取公开 HTTPS SKILL.md 链接。
 * 禁重定向、禁代理、10 秒超时、256 KiB 响应体硬上限，自动重写 GitHub blob 链接为 raw.githubusercontent.com。
 */
@Component
@RequiredArgsConstructor
public class PinnedSkillUrlFetcher implements SkillUrlFetcher {
  /** 最大 URL 字符长度。 */
  private static final int MAX_URL_LENGTH = 1024;

  /** 远程响应体硬上限：256 KiB。 */
  public static final int MAX_RESPONSE_BYTES = 256 * 1024;

  /** 连接与读取总超时：10 秒。 */
  private static final Timeout TIMEOUT = Timeout.ofSeconds(10);

  /** GitHub blob 链接匹配模式。 */
  private static final Pattern GITHUB_BLOB_PATTERN =
      Pattern.compile("^https://github\\.com/([^/]+)/([^/]+)/blob/([^/]+)/(.+)$");

  /** 技能导入配置（控制是否允许回环 HTTP 测试端点）。 */
  private final AgentSkillProperties properties;

  @Override
  public FetchedSkillUrl fetch(String rawUrl) {
    String targetUrl = rewriteUrl(rawUrl);
    boolean allowLocal = properties.isAllowLoopbackHttp();
    URI uri = McpEndpointPolicy.parse(targetUrl, allowLocal);
    InetAddress[] addresses;
    try {
      addresses = McpEndpointPolicy.addresses(targetUrl, allowLocal);
    } catch (UnknownHostException unknown) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    PoolingHttpClientConnectionManager manager = buildPinnedManager(uri.getHost(), addresses);
    HttpClientBuilder clientBuilder =
        HttpClients.custom()
            .setConnectionManager(manager)
            .setRoutePlanner(new DefaultRoutePlanner(DefaultSchemePortResolver.INSTANCE))
            .disableAutomaticRetries()
            .disableRedirectHandling()
            .disableCookieManagement()
            .disableAuthCaching()
            .disableConnectionState();
    RequestConfig requestConfig =
        RequestConfig.custom()
            .setAuthenticationEnabled(false)
            .setRedirectsEnabled(false)
            .setProtocolUpgradeEnabled(false)
            .setConnectionRequestTimeout(TIMEOUT)
            .setResponseTimeout(TIMEOUT)
            .build();
    CloseableHttpClient client = clientBuilder.setDefaultRequestConfig(requestConfig).build();
    try {
      HttpGet request = new HttpGet(uri);
      request.setHeader("Accept", "text/markdown, text/plain;q=0.9, */*;q=0.1");
      request.setHeader("User-Agent", "DontsKb-SkillImport/1.0");
      try (ClassicHttpResponse response = client.executeOpen(null, request, null)) {
        int status = response.getCode();
        if (status < 200 || status >= 300) {
          if (status >= 500) {
            throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
          }
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        byte[] bytes = readBoundedResponse(response);
        String content = SkillContentValidator.decodeUtf8Strict(bytes);
        return new FetchedSkillUrl(targetUrl, content);
      }
    } catch (BusinessException expected) {
      throw expected;
    } catch (IOException transport) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    } finally {
      client.close(CloseMode.IMMEDIATE);
      manager.close(CloseMode.IMMEDIATE);
    }
  }

  /** 校验并重写 GitHub blob 链接为 raw.githubusercontent.com 直链。 */
  public static String rewriteUrl(String rawUrl) {
    if (rawUrl == null || rawUrl.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String trimmed = rawUrl.strip();
    if (trimmed.length() > MAX_URL_LENGTH) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Matcher matcher = GITHUB_BLOB_PATTERN.matcher(trimmed);
    if (matcher.matches()) {
      return "https://raw.githubusercontent.com/"
          + matcher.group(1)
          + "/"
          + matcher.group(2)
          + "/"
          + matcher.group(3)
          + "/"
          + matcher.group(4);
    }
    return trimmed;
  }

  private static byte[] readBoundedResponse(ClassicHttpResponse response) throws IOException {
    if (response.getEntity() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try (InputStream input = response.getEntity().getContent()) {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] chunk = new byte[8192];
      int read;
      int total = 0;
      while ((read = input.read(chunk)) != -1) {
        total += read;
        if (total > MAX_RESPONSE_BYTES) {
          throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
        }
        out.write(chunk, 0, read);
      }
      return out.toByteArray();
    }
  }

  private static PoolingHttpClientConnectionManager buildPinnedManager(
      String host, InetAddress[] approved) {
    DnsResolver pinned =
        new DnsResolver() {
          @Override
          public InetAddress[] resolve(String requested) throws UnknownHostException {
            if (!requested.equalsIgnoreCase(host)) {
              throw new UnknownHostException("Unapproved host");
            }
            return approved.clone();
          }

          @Override
          public String resolveCanonicalHostname(String requested) throws UnknownHostException {
            if (!requested.equalsIgnoreCase(host)) {
              throw new UnknownHostException("Unapproved host");
            }
            return host;
          }
        };
    PoolingHttpClientConnectionManagerBuilder builder =
        new PoolingHttpClientConnectionManagerBuilder() {
          @Override
          protected HttpClientConnectionOperator createConnectionOperator(
              SchemePortResolver scheme, DnsResolver dns, TlsSocketStrategy tls) {
            Lookup<TlsSocketStrategy> tlsStrategies =
                RegistryBuilder.<TlsSocketStrategy>create().register("https", tls).build();
            return new DefaultHttpClientConnectionOperator(
                proxy -> new Socket(Proxy.NO_PROXY), scheme, dns, tlsStrategies);
          }
        };
    builder.setDnsResolver(pinned).setMaxConnTotal(1).setMaxConnPerRoute(1);
    ConnectionConfig connectionConfig =
        ConnectionConfig.custom().setConnectTimeout(TIMEOUT).setSocketTimeout(TIMEOUT).build();
    builder.setDefaultConnectionConfig(connectionConfig);
    SocketConfig socketConfig = SocketConfig.custom().setSoTimeout(TIMEOUT).build();
    builder.setDefaultSocketConfig(socketConfig);
    TlsConfig tlsConfig = TlsConfig.custom().setHandshakeTimeout(TIMEOUT).build();
    return builder.setDefaultTlsConfig(tlsConfig).build();
  }
}
