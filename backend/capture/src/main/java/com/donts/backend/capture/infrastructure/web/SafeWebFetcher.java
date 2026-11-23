package com.donts.backend.capture.infrastructure.web;

import com.donts.backend.capture.application.snapshot.port.WebPageFetcher;
import com.donts.backend.capture.domain.snapshot.model.PublicWebTarget;
import com.donts.backend.capture.domain.snapshot.model.SnapshotError;
import com.donts.backend.capture.domain.snapshot.model.SnapshotFailure;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.donts.backend.common.net.OutboundProxyResolver;
import java.io.IOException;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * 具备完整 SSRF 防护的安全网页与封面图抓取器：
 * 禁止非标准端口与私有网段、全链路 DNS 钉住、每跳重校验且最多跟随 5 次重定向、严格限制响应体大小与总时长；
 * 当账号启用出站代理时，{@code https://} 目标通过 Cloudflare Worker {@code /fetch} 转发。
 */
@Component
public class SafeWebFetcher implements WebPageFetcher {
  /**
   * 网页 HTML 正文最大抓取预算（2 MiB）。
   */
  public static final int MAX_HTML_BYTES = 2 * 1024 * 1024;

  /**
   * 封面图最大下载预算（3 MiB）。
   */
  public static final int MAX_IMAGE_BYTES = 3 * 1024 * 1024;

  /**
   * 允许跟随的最大 HTTP 重定向次数。
   */
  private static final int MAX_REDIRECTS = 5;

  /**
   * 默认全链路抓取预算。
   */
  private static final Duration DEFAULT_TOTAL_TIMEOUT = Duration.ofSeconds(15);

  /**
   * 网页抓取 Accept 请求头。
   */
  private static final String HTML_ACCEPT = "text/html, application/xhtml+xml";

  /**
   * 封面图片抓取 Accept 请求头。
   */
  private static final String IMAGE_ACCEPT =
      "image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5";

  /**
   * 代理上游响应体超限返回的 HTTP 状态码。
   */
  private static final int HTTP_PAYLOAD_TOO_LARGE = 413;

  /**
   * 受限单跳 HTTP 传输实现。
   */
  private final WebTransport transport;

  /**
   * DNS 解析器，允许测试替换以注入私有地址或混合解析场景。
   */
  private final DnsLookup dnsLookup;

  /**
   * 整次多跳抓取共享的绝对截止预算。
   */
  private final Duration totalTimeout;

  /**
   * 可选按账号解析 Cloudflare 出站代理配置。
   */
  private final OutboundProxyResolver proxyResolver;

  /**
   * 直连构造（不含出站代理解析器，保留给单参测试或调用方）。
   */
  public SafeWebFetcher(WebTransport transport) {
    this(
        transport,
        host -> Arrays.asList(InetAddress.getAllByName(host)),
        DEFAULT_TOTAL_TIMEOUT,
        null);
  }

  /**
   * Spring 默认注入构造函数。
   */
  @Autowired
  public SafeWebFetcher(
      WebTransport transport, ObjectProvider<OutboundProxyResolver> proxyResolverProvider) {
    this(
        transport,
        host -> Arrays.asList(InetAddress.getAllByName(host)),
        DEFAULT_TOTAL_TIMEOUT,
        proxyResolverProvider == null ? null : proxyResolverProvider.getIfAvailable());
  }

  /**
   * 测试用可定制 DNS 与总超时预算的构造函数。
   */
  SafeWebFetcher(WebTransport transport, DnsLookup dnsLookup, Duration totalTimeout) {
    this(transport, dnsLookup, totalTimeout, null);
  }

  /**
   * 测试用可定制 DNS、总超时预算与出站代理的构造函数。
   */
  SafeWebFetcher(
      WebTransport transport,
      DnsLookup dnsLookup,
      Duration totalTimeout,
      OutboundProxyResolver proxyResolver) {
    this.transport = transport;
    this.dnsLookup = dnsLookup;
    this.totalTimeout = totalTimeout;
    this.proxyResolver = proxyResolver;
  }

  @Override
  public FetchedPage fetch(String source) {
    return fetch(null, source);
  }

  @Override
  public FetchedPage fetch(String ownerId, String source) {
    WebTransport.FetchSpec spec = new WebTransport.FetchSpec(HTML_ACCEPT, MAX_HTML_BYTES, false);
    HopOutcome outcome = fetchWithOptionalProxy(ownerId, source, spec);
    return new FetchedPage(
        outcome.finalUri(), outcome.response().contentType(), outcome.response().body());
  }

  @Override
  public FetchedImage fetchImage(String source) {
    return fetchImage(null, source);
  }

  @Override
  public FetchedImage fetchImage(String ownerId, String source) {
    WebTransport.FetchSpec spec = new WebTransport.FetchSpec(IMAGE_ACCEPT, MAX_IMAGE_BYTES, true);
    HopOutcome outcome = fetchWithOptionalProxy(ownerId, source, spec);
    return new FetchedImage(
        outcome.finalUri(), outcome.response().contentType(), outcome.response().body());
  }

  private HopOutcome fetchWithOptionalProxy(
      String ownerId, String source, WebTransport.FetchSpec spec) {
    URI target = PublicWebTarget.parse(source);
    Optional<OutboundProxyConfig> resolved =
        ownerId != null && "https".equalsIgnoreCase(target.getScheme()) && proxyResolver != null
            ? proxyResolver.resolve(ownerId)
            : Optional.empty();
    if (resolved.isEmpty()) {
      return executeWithRedirects(target, spec);
    }
    OutboundProxyConfig proxy = resolved.get();
    if (proxy.isLoopbackHttp()) {
      throw new SnapshotFailure(SnapshotError.BLOCKED_TARGET);
    }
    List<InetAddress> proxyAddresses = resolvePublicAddresses(proxy.endpointUri());
    Instant deadline = Instant.now().plus(totalTimeout);
    if (!Instant.now().isBefore(deadline)) {
      throw new SnapshotFailure(SnapshotError.NETWORK_ERROR);
    }
    WebTransport.FetchSpec authSpec =
        new WebTransport.FetchSpec(
            spec.acceptHeader(), spec.maxBytes(), spec.expectImage(), proxy.bearerHeaderValue());
    WebTransport.Response response =
        sendHop(proxy.fetchUri(target.toString()), proxyAddresses, deadline, authSpec);
    int status = response.status();
    if (status == HTTP_PAYLOAD_TOO_LARGE) {
      throw new SnapshotFailure(SnapshotError.TOO_LARGE);
    }
    requireSuccessStatus(status);
    return new HopOutcome(target, response);
  }

  private HopOutcome executeWithRedirects(URI current, WebTransport.FetchSpec spec) {
    Instant deadline = Instant.now().plus(totalTimeout);
    for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!Instant.now().isBefore(deadline)) {
        throw new SnapshotFailure(SnapshotError.NETWORK_ERROR);
      }
      List<InetAddress> addresses = resolvePublicAddresses(current);
      WebTransport.Response response = sendHop(current, addresses, deadline, spec);
      int status = response.status();
      if (isRedirect(status)) {
        if (hop == MAX_REDIRECTS) {
          throw new SnapshotFailure(SnapshotError.TOO_MANY_REDIRECTS);
        }
        current = resolveRedirectTarget(current, response.location());
        continue;
      }
      requireSuccessStatus(status);
      return new HopOutcome(current, response);
    }
    throw new SnapshotFailure(SnapshotError.TOO_MANY_REDIRECTS);
  }

  private List<InetAddress> resolvePublicAddresses(URI target) {
    List<InetAddress> addresses;
    try {
      addresses = dnsLookup.resolve(PublicWebTarget.host(target));
    } catch (UnknownHostException _) {
      throw new SnapshotFailure(SnapshotError.NETWORK_ERROR);
    }
    if (addresses == null || addresses.isEmpty()) {
      throw new SnapshotFailure(SnapshotError.NETWORK_ERROR);
    }
    for (InetAddress address : addresses) {
      if (!PublicWebTarget.isPublic(address)) {
        throw new SnapshotFailure(SnapshotError.BLOCKED_TARGET);
      }
    }
    return List.copyOf(addresses);
  }

  private WebTransport.Response sendHop(
      URI target, List<InetAddress> addresses, Instant deadline, WebTransport.FetchSpec spec) {
    try {
      return transport.send(target, addresses, deadline, spec);
    } catch (SnapshotFailure failure) {
      throw failure;
    } catch (IOException _) {
      throw new SnapshotFailure(SnapshotError.NETWORK_ERROR);
    }
  }

  private static boolean isRedirect(int status) {
    return status == 301 || status == 302 || status == 303 || status == 307 || status == 308;
  }

  private static URI resolveRedirectTarget(URI base, String location) {
    if (location == null || location.isBlank()) {
      throw new SnapshotFailure(SnapshotError.NETWORK_ERROR);
    }
    try {
      URI resolved = base.resolve(location.trim());
      return PublicWebTarget.parse(resolved.toString());
    } catch (SnapshotFailure failure) {
      throw failure;
    } catch (IllegalArgumentException _) {
      throw new SnapshotFailure(SnapshotError.BLOCKED_TARGET);
    }
  }

  private static void requireSuccessStatus(int status) {
    if (status >= 200 && status < 300) {
      return;
    }
    if (status >= 500) {
      throw new SnapshotFailure(SnapshotError.HTTP_5XX);
    }
    throw new SnapshotFailure(SnapshotError.HTTP_4XX);
  }

  /**
   * 域名解析策略函数式接口。
   */
  @FunctionalInterface
  interface DnsLookup {
    /**
     * 解析目标域名全部关联 IP 地址。
     */
    List<InetAddress> resolve(String host) throws UnknownHostException;
  }

  private record HopOutcome(URI finalUri, WebTransport.Response response) {}
}
