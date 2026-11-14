package com.donts.backend.capture.infrastructure.preview;

import com.donts.backend.capture.domain.preview.model.PreviewError;
import com.donts.backend.capture.domain.preview.model.PreviewFailure;
import com.donts.backend.capture.domain.preview.model.PublicWebTarget;
import jakarta.annotation.PreDestroy;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.*;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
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
import org.apache.hc.core5.http.Header;
import org.apache.hc.core5.http.config.Registry;
import org.apache.hc.core5.http.config.RegistryBuilder;
import org.apache.hc.core5.http.io.SocketConfig;
import org.apache.hc.core5.io.CloseMode;
import org.apache.hc.core5.util.Timeout;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Component;

/**
 * 每跳独立连接，保留原Host/SNI/证书校验；不携带应用凭据、代理或Cookie。
 */
@Component
public class ApachePinnedTransport implements WebTransport, AutoCloseable {
  /**
   * 请求绝对deadline到时主动取消socket，不靠可被持续body刷新的一次read超时。
   */
  private final ScheduledThreadPoolExecutor deadlines;

  public ApachePinnedTransport() {
    deadlines =
        new ScheduledThreadPoolExecutor(
            1,
            task -> {
              Thread thread = new Thread(task, "capture-http-deadlines");
              thread.setDaemon(true);
              return thread;
            });
    deadlines.setRemoveOnCancelPolicy(true);
  }

  @Override
  @PreDestroy
  public void close() {
    deadlines.shutdownNow();
  }

  @Override
  public Response get(URI uri, InetAddress address, Duration remaining) throws IOException {
    long end = System.nanoTime() + remaining.toNanos();
    Timeout connect = Timeout.ofMilliseconds(Math.clamp(remaining.toMillis(), 1, 3000));
    Timeout responseTimeout = Timeout.ofMilliseconds(Math.max(1, remaining.toMillis()));
    PoolingHttpClientConnectionManager manager = pinnedConnections(uri, address, connect);
    HttpGet request = new HttpGet(uri);
    request.setHeader(HttpHeaders.ACCEPT, "text/html, application/xhtml+xml");
    request.setHeader(HttpHeaders.ACCEPT_ENCODING, WebTransport.IDENTITY_ENCODING);
    request.setHeader(HttpHeaders.USER_AGENT, "DontsKb-Preview/1.0");
    CloseableHttpClient client = directClient(manager, connect, responseTimeout);
    ScheduledFuture<?> cancellation =
        deadlines.schedule(
            request::cancel, Math.max(1, end - System.nanoTime()), TimeUnit.NANOSECONDS);
    try {
      if (System.nanoTime() >= end) {
        throw new PreviewFailure(PreviewError.NETWORK_ERROR);
      }
      try (ClassicHttpResponse response = client.executeOpen(null, request, null)) {
        try {
          return readResponse(response, end);
        } finally {
          // 必须先中止socket再关闭response，避免重定向或超大响应关闭时排空body。
          request.cancel();
          client.close(CloseMode.IMMEDIATE);
        }
      }
    } finally {
      cancellation.cancel(false);
      request.cancel();
      client.close(CloseMode.IMMEDIATE);
      manager.close(CloseMode.IMMEDIATE);
    }
  }

  private PoolingHttpClientConnectionManager pinnedConnections(
      URI uri, InetAddress address, Timeout connect) {
    String host = PublicWebTarget.host(uri);
    DnsResolver pinned =
        new DnsResolver() {
          @Override
          public InetAddress[] resolve(String requested) throws UnknownHostException {
            if (!requested.equalsIgnoreCase(host) && !requested.equalsIgnoreCase(uri.getHost())) {
              throw new UnknownHostException("Unexpected hostname");
            }
            return new InetAddress[] {address};
          }

          @Override
          public String resolveCanonicalHostname(String requested) throws UnknownHostException {
            if (!requested.equalsIgnoreCase(host)) {
              throw new UnknownHostException("Unexpected hostname");
            }
            return host;
          }
        };
    PoolingHttpClientConnectionManagerBuilder direct =
        new PoolingHttpClientConnectionManagerBuilder() {
          @Override
          protected HttpClientConnectionOperator createConnectionOperator(
              SchemePortResolver schemeResolver, DnsResolver dnsResolver, TlsSocketStrategy tls) {
            // DefaultRoutePlanner不读取HTTP代理；NO_PROXY也明确排除JDK全局SOCKS设置。
            Registry<TlsSocketStrategy> tlsStrategies =
                RegistryBuilder.<TlsSocketStrategy>create().register("https", tls).build();
            return new DefaultHttpClientConnectionOperator(
                proxy -> new Socket(Proxy.NO_PROXY), schemeResolver, dnsResolver, tlsStrategies);
          }
        };
    direct.setDnsResolver(pinned).setMaxConnTotal(1).setMaxConnPerRoute(1);
    ConnectionConfig connectionConfig =
        ConnectionConfig.custom().setConnectTimeout(connect).setSocketTimeout(connect).build();
    direct.setDefaultConnectionConfig(connectionConfig);
    SocketConfig socketConfig = SocketConfig.custom().setSoTimeout(connect).build();
    direct.setDefaultSocketConfig(socketConfig);
    TlsConfig tlsConfig = TlsConfig.custom().setHandshakeTimeout(connect).build();
    return direct.setDefaultTlsConfig(tlsConfig).build();
  }

  private CloseableHttpClient directClient(
      PoolingHttpClientConnectionManager manager, Timeout connect, Timeout responseTimeout) {
    HttpClientBuilder client =
        HttpClients.custom()
            .setConnectionManager(manager)
            .setRoutePlanner(new DefaultRoutePlanner(DefaultSchemePortResolver.INSTANCE))
            .disableAutomaticRetries()
            .disableRedirectHandling()
            .disableCookieManagement()
            .disableAuthCaching()
            .disableConnectionState()
            .disableContentCompression();
    RequestConfig requestConfig =
        RequestConfig.custom()
            .setAuthenticationEnabled(false)
            .setRedirectsEnabled(false)
            .setProtocolUpgradeEnabled(false)
            .setConnectionRequestTimeout(connect)
            .setResponseTimeout(responseTimeout)
            .build();
    return client.setDefaultRequestConfig(requestConfig).build();
  }

  private Response readResponse(ClassicHttpResponse response, long end) throws IOException {
    Map<String, String> headers = new LinkedHashMap<>();
    for (Header header : response.getHeaders()) {
      headers.putIfAbsent(header.getName().toLowerCase(Locale.ROOT), header.getValue());
    }
    int status = response.getCode();
    if (status >= 300 && status < 400) {
      return new Response(status, headers, new byte[0]);
    }
    SafeWebFetcher.requireHtml(status, headers);
    ByteArrayOutputStream output = new ByteArrayOutputStream();
    if (response.getEntity() != null) {
      InputStream input = response.getEntity().getContent();
      byte[] buffer = new byte[8192];
      int count;
      while ((count = input.read(buffer)) != -1) {
        if (Thread.currentThread().isInterrupted() || System.nanoTime() > end) {
          throw new PreviewFailure(PreviewError.NETWORK_ERROR);
        }
        if (count > SafeWebFetcher.MAX_BYTES - output.size()) {
          throw new PreviewFailure(PreviewError.TOO_LARGE);
        }
        output.write(buffer, 0, count);
      }
    }
    return new Response(status, headers, output.toByteArray());
  }
}
