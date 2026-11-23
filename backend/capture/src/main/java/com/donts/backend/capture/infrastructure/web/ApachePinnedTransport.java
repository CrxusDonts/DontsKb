package com.donts.backend.capture.infrastructure.web;

import com.donts.backend.capture.domain.snapshot.model.PublicWebTarget;
import com.donts.backend.capture.domain.snapshot.model.SnapshotError;
import com.donts.backend.capture.domain.snapshot.model.SnapshotFailure;
import com.donts.backend.common.net.PinnedHttpConnections;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.apache.hc.client5.http.classic.methods.HttpGet;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClientBuilder;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManager;
import org.apache.hc.core5.http.ClassicHttpResponse;
import org.apache.hc.core5.http.Header;
import org.apache.hc.core5.http.HttpEntity;
import org.apache.hc.core5.http.HttpHeaders;
import org.apache.hc.core5.util.Timeout;
import org.springframework.stereotype.Component;

/**
 * 基于 Apache HttpClient 5 的单跳安全传输实现：钉住 DNS、禁用代理与自动重定向、强制有界读取与全链路超时。
 */
@Component
public class ApachePinnedTransport implements WebTransport {
  /**
   * 对外声明的安全抓取客户端 User-Agent。
   */
  private static final String USER_AGENT = "DontsKbCaptureBot/2.0";

  /**
   * 流式读取单次缓冲块大小。
   */
  private static final int READ_CHUNK_SIZE = 8192;

  /**
   * 仅允许的非图片 HTML 网页 MIME 集合。
   */
  private static final Set<String> HTML_MIME_TYPES = Set.of("text/html", "application/xhtml+xml");

  /**
   * 白名单光栅封面图片 MIME 集合。
   */
  private static final Set<String> IMAGE_MIME_TYPES =
      Set.of("image/png", "image/jpeg", "image/jpg", "image/gif", "image/webp", "image/avif");

  @Override
  public Response send(URI uri, List<InetAddress> addresses, Instant deadline, FetchSpec spec)
      throws IOException, SnapshotFailure {
    long remainingMillis = Math.max(1L, Duration.between(Instant.now(), deadline).toMillis());
    String targetHost = PublicWebTarget.host(uri);
    InetAddress[] pinned = addresses.toArray(InetAddress[]::new);
    Timeout timeout = Timeout.ofMilliseconds(remainingMillis);

    PoolingHttpClientConnectionManager manager =
        PinnedHttpConnections.buildConnectionManager(targetHost, pinned, timeout, timeout, timeout);
    RequestConfig requestConfig = buildRequestConfig(remainingMillis);
    try (PoolingHttpClientConnectionManager managedPool = manager;
        CloseableHttpClient client = buildClient(managedPool, requestConfig)) {
      HttpGet request = new HttpGet(uri);
      request.setHeader(HttpHeaders.ACCEPT, spec.acceptHeader());
      request.setHeader(HttpHeaders.USER_AGENT, USER_AGENT);
      request.setHeader(HttpHeaders.ACCEPT_ENCODING, "identity");
      if (spec.authorizationHeader() != null && !spec.authorizationHeader().isBlank()) {
        request.setHeader(HttpHeaders.AUTHORIZATION, spec.authorizationHeader());
      }

      AtomicBoolean completed = new AtomicBoolean(false);
      Thread watchdog = startDeadlineWatchdog(request, remainingMillis, completed);
      try {
        return client.execute(request, response -> readResponse(response, spec));
      } finally {
        completed.set(true);
        watchdog.interrupt();
      }
    }
  }

  private static RequestConfig buildRequestConfig(long remainingMillis) {
    RequestConfig.Builder builder = RequestConfig.custom();
    builder.setRedirectsEnabled(false);
    builder.setAuthenticationEnabled(false);
    builder.setContentCompressionEnabled(false);
    builder.setConnectTimeout(remainingMillis, TimeUnit.MILLISECONDS);
    builder.setConnectionRequestTimeout(remainingMillis, TimeUnit.MILLISECONDS);
    builder.setResponseTimeout(remainingMillis, TimeUnit.MILLISECONDS);
    builder.setHardCancellationEnabled(true);
    return builder.build();
  }

  private static CloseableHttpClient buildClient(
      PoolingHttpClientConnectionManager manager, RequestConfig requestConfig) {
    HttpClientBuilder builder = HttpClients.custom();
    builder.setConnectionManager(manager);
    builder.setDefaultRequestConfig(requestConfig);
    builder.setProxySelector(PinnedHttpConnections.NO_PROXY_SELECTOR);
    builder.disableRedirectHandling();
    builder.disableAuthCaching();
    builder.disableCookieManagement();
    builder.disableContentCompression();
    builder.disableAutomaticRetries();
    return builder.build();
  }

  private static Thread startDeadlineWatchdog(
      HttpGet request, long remainingMillis, AtomicBoolean completed) {
    return Thread.ofVirtual()
        .name("capture-web-deadline")
        .start(
            () -> {
              try {
                Thread.sleep(remainingMillis);
                if (!completed.get()) {
                  request.cancel();
                }
              } catch (InterruptedException _) {
                Thread.currentThread().interrupt();
              }
            });
  }

  private static Response readResponse(ClassicHttpResponse response, FetchSpec spec)
      throws IOException {
    int status = response.getCode();
    String contentType = headerValue(response.getFirstHeader(HttpHeaders.CONTENT_TYPE));
    String location = headerValue(response.getFirstHeader(HttpHeaders.LOCATION));
    if (status >= 300 && status < 400) {
      return new Response(status, contentType, location, new byte[0]);
    }
    if (status < 200 || status >= 300) {
      return new Response(status, contentType, location, new byte[0]);
    }
    validateContentType(contentType, spec.expectImage());
    HttpEntity entity = response.getEntity();
    if (entity == null) {
      return new Response(status, contentType, location, new byte[0]);
    }
    long advertisedLength = entity.getContentLength();
    if (advertisedLength > spec.maxBytes()) {
      throw new SnapshotFailure(SnapshotError.TOO_LARGE);
    }
    byte[] body = readBounded(entity.getContent(), spec.maxBytes());
    return new Response(status, contentType, location, body);
  }

  private static void validateContentType(String contentType, boolean expectImage) {
    String mime = normalizeMime(contentType);
    if (expectImage) {
      if (!IMAGE_MIME_TYPES.contains(mime)) {
        throw new SnapshotFailure(SnapshotError.INVALID_IMAGE);
      }
      return;
    }
    if (!HTML_MIME_TYPES.contains(mime)) {
      throw new SnapshotFailure(SnapshotError.NON_HTML);
    }
  }

  private static byte[] readBounded(InputStream input, int maxBytes) throws IOException {
    if (input == null) {
      return new byte[0];
    }
    try (InputStream stream = input) {
      ByteArrayOutputStream buffer = new ByteArrayOutputStream();
      byte[] chunk = new byte[READ_CHUNK_SIZE];
      int total = 0;
      int read;
      while ((read = stream.read(chunk)) != -1) {
        total += read;
        if (total > maxBytes) {
          throw new SnapshotFailure(SnapshotError.TOO_LARGE);
        }
        buffer.write(chunk, 0, read);
      }
      return buffer.toByteArray();
    }
  }

  private static String headerValue(Header header) {
    return header == null ? null : header.getValue();
  }

  private static String normalizeMime(String contentType) {
    if (contentType == null) {
      return "";
    }
    int semicolon = contentType.indexOf(';');
    String essence = semicolon >= 0 ? contentType.substring(0, semicolon) : contentType;
    return essence.trim().toLowerCase(Locale.ROOT);
  }
}
