package com.donts.backend.capture.infrastructure.web;

import com.donts.backend.capture.application.snapshot.port.WebPageFetcher;
import com.donts.backend.capture.domain.snapshot.model.PublicWebTarget;
import com.donts.backend.capture.domain.snapshot.model.SnapshotError;
import com.donts.backend.capture.domain.snapshot.model.SnapshotFailure;
import java.io.IOException;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * 具备完整 SSRF 防护的安全网页与封面图抓取器：
 * 禁止非标准端口与私有网段、全链路 DNS 钉住、每跳重校验且最多跟随 5 次重定向、严格限制响应体大小与总时长。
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
   * Spring 默认注入构造函数。
   */
  @Autowired
  public SafeWebFetcher(WebTransport transport) {
    this(transport, host -> Arrays.asList(InetAddress.getAllByName(host)), DEFAULT_TOTAL_TIMEOUT);
  }

  /**
   * 测试用可定制 DNS 与总超时预算的构造函数。
   */
  SafeWebFetcher(WebTransport transport, DnsLookup dnsLookup, Duration totalTimeout) {
    this.transport = transport;
    this.dnsLookup = dnsLookup;
    this.totalTimeout = totalTimeout;
  }

  @Override
  public FetchedPage fetch(String source) {
    WebTransport.FetchSpec spec = new WebTransport.FetchSpec(HTML_ACCEPT, MAX_HTML_BYTES, false);
    HopOutcome outcome = executeWithRedirects(source, spec);
    return new FetchedPage(
        outcome.finalUri(), outcome.response().contentType(), outcome.response().body());
  }

  @Override
  public FetchedImage fetchImage(String source) {
    WebTransport.FetchSpec spec = new WebTransport.FetchSpec(IMAGE_ACCEPT, MAX_IMAGE_BYTES, true);
    HopOutcome outcome = executeWithRedirects(source, spec);
    return new FetchedImage(
        outcome.finalUri(), outcome.response().contentType(), outcome.response().body());
  }

  private HopOutcome executeWithRedirects(String source, WebTransport.FetchSpec spec) {
    URI current = PublicWebTarget.parse(source);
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
