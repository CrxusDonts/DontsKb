package com.donts.backend.capture.infrastructure.preview;

import com.donts.backend.capture.domain.preview.model.PreviewError;
import com.donts.backend.capture.domain.preview.model.PreviewFailure;
import com.donts.backend.capture.domain.preview.model.PublicWebTarget;
import jakarta.annotation.PreDestroy;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.Socket;
import java.net.URI;
import java.net.UnknownHostException;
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
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.DefaultHttpClientConnectionOperator;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManager;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.client5.http.impl.routing.DefaultRoutePlanner;
import org.apache.hc.client5.http.io.HttpClientConnectionOperator;
import org.apache.hc.client5.http.ssl.TlsSocketStrategy;
import org.apache.hc.core5.http.ClassicHttpResponse;
import org.apache.hc.core5.http.Header;
import org.apache.hc.core5.http.config.RegistryBuilder;
import org.apache.hc.core5.http.io.SocketConfig;
import org.apache.hc.core5.io.CloseMode;
import org.apache.hc.core5.util.Timeout;
import org.springframework.stereotype.Component;

/** 每跳独立连接，保留原Host/SNI/证书校验；不携带应用凭据、代理或Cookie。 */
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
  public Response get(URI uri, InetAddress address, Duration remaining) throws Exception {
    long end = System.nanoTime() + remaining.toNanos();
    String host = PublicWebTarget.host(uri);
    Timeout connect = Timeout.ofMilliseconds(Math.max(1, Math.min(3000, remaining.toMillis())));
    Timeout responseTimeout = Timeout.ofMilliseconds(Math.max(1, remaining.toMillis()));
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
            return new DefaultHttpClientConnectionOperator(
                proxy -> new Socket(Proxy.NO_PROXY),
                schemeResolver,
                dnsResolver,
                RegistryBuilder.<TlsSocketStrategy>create().register("https", tls).build());
          }
        };
    PoolingHttpClientConnectionManager manager =
        direct
            .setDnsResolver(pinned)
            .setMaxConnTotal(1)
            .setMaxConnPerRoute(1)
            .setDefaultConnectionConfig(
                ConnectionConfig.custom()
                    .setConnectTimeout(connect)
                    .setSocketTimeout(connect)
                    .build())
            .setDefaultSocketConfig(SocketConfig.custom().setSoTimeout(connect).build())
            .setDefaultTlsConfig(TlsConfig.custom().setHandshakeTimeout(connect).build())
            .build();
    HttpGet request = new HttpGet(uri);
    request.setHeader("Accept", "text/html, application/xhtml+xml");
    request.setHeader("Accept-Encoding", "identity");
    request.setHeader("User-Agent", "DontsKb-Preview/1.0");
    CloseableHttpClient client =
        HttpClients.custom()
            .setConnectionManager(manager)
            .setRoutePlanner(new DefaultRoutePlanner(DefaultSchemePortResolver.INSTANCE))
            .disableAutomaticRetries()
            .disableRedirectHandling()
            .disableCookieManagement()
            .disableAuthCaching()
            .disableConnectionState()
            .disableContentCompression()
            .setDefaultRequestConfig(
                RequestConfig.custom()
                    .setAuthenticationEnabled(false)
                    .setRedirectsEnabled(false)
                    .setProtocolUpgradeEnabled(false)
                    .setConnectionRequestTimeout(connect)
                    .setResponseTimeout(responseTimeout)
                    .build())
            .build();
    ClassicHttpResponse response = null;
    ScheduledFuture<?> cancellation =
        deadlines.schedule(
            request::cancel, Math.max(1, end - System.nanoTime()), TimeUnit.NANOSECONDS);
    try {
      if (System.nanoTime() >= end) {
        throw new PreviewFailure(PreviewError.NETWORK_ERROR);
      }
      response = client.executeOpen(null, request, null);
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
        long deadline = end;
        while ((count = input.read(buffer)) != -1) {
          if (Thread.currentThread().isInterrupted() || System.nanoTime() > deadline) {
            throw new PreviewFailure(PreviewError.NETWORK_ERROR);
          }
          if (count > SafeWebFetcher.MAX_BYTES - output.size()) {
            throw new PreviewFailure(PreviewError.TOO_LARGE);
          }
          output.write(buffer, 0, count);
        }
      }
      return new Response(status, headers, output.toByteArray());
    } finally {
      // 取消并立即断开连接，不为复用连接而无限排空重定向/超大响应体。
      cancellation.cancel(false);
      request.cancel();
      client.close(CloseMode.IMMEDIATE);
      if (response != null) {
        response.close();
      }
      manager.close(CloseMode.IMMEDIATE);
    }
  }
}
