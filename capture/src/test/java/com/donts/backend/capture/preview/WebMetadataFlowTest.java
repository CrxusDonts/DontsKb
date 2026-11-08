package com.donts.backend.capture.preview;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;

import com.donts.backend.capture.application.preview.port.WebPageFetcher.FetchedPage;
import com.donts.backend.capture.domain.preview.model.PreviewError;
import com.donts.backend.capture.domain.preview.model.PreviewFailure;
import com.donts.backend.capture.domain.preview.model.PublicWebTarget;
import com.donts.backend.capture.domain.preview.model.WebMetadata;
import com.donts.backend.capture.infrastructure.preview.ApachePinnedTransport;
import com.donts.backend.capture.infrastructure.preview.JsoupMetadataParser;
import com.donts.backend.capture.infrastructure.preview.SafeWebFetcher;
import com.donts.backend.capture.infrastructure.preview.WebTransport;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.parallel.ResourceLock;
import org.junit.jupiter.api.parallel.Resources;

class WebMetadataFlowTest {
  @Test
  void fetchedPagesAndTransportResponsesCompareByteContentsWithoutExposingPayloads() {
    URI url = URI.create("https://example.test/");
    byte[] payload = "private fetched HTML".getBytes(StandardCharsets.UTF_8);
    FetchedPage page = new FetchedPage(url, "text/html", payload);
    FetchedPage equivalent = new FetchedPage(url, "text/html", payload.clone());
    assertThat(page)
        .isEqualTo(equivalent)
        .hasSameHashCodeAs(equivalent)
        .isNotEqualTo(new FetchedPage(url, "text/html", new byte[] {1}));
    assertThat(page.toString()).doesNotContain("private fetched HTML", "[B@");
    payload[0] = 0;
    page.bytes()[0] = 0;
    assertThat(page).isEqualTo(equivalent);

    byte[] body = "private response".getBytes(StandardCharsets.UTF_8);
    Map<String, String> headers = Map.of("content-type", "text/html");
    WebTransport.Response response = new WebTransport.Response(200, headers, body);
    WebTransport.Response sameResponse = new WebTransport.Response(200, headers, body.clone());
    assertThat(response)
        .isEqualTo(sameResponse)
        .hasSameHashCodeAs(sameResponse)
        .isNotEqualTo(new WebTransport.Response(201, headers, body))
        .isNotEqualTo(new WebTransport.Response(200, Map.of(), body))
        .isNotEqualTo(new WebTransport.Response(200, headers, new byte[] {1}));
    assertThat(response.toString()).doesNotContain("private response", "[B@");
    body[0] = 0;
    response.bytes()[0] = 0;
    assertThat(response).isEqualTo(sameResponse);
  }

  @Test
  void allResolvedAddressesMustBePublicAndEveryRedirectIsRevalidated() throws Exception {
    for (String address :
        List.of(
            "127.0.0.1",
            "10.0.0.1",
            "169.254.169.254",
            "100.64.0.1",
            "172.16.0.1",
            "192.168.1.1",
            "192.0.2.1",
            "198.18.0.1",
            "198.51.100.1",
            "203.0.113.1",
            "224.0.0.1",
            "240.0.0.1",
            "::1",
            "fc00::1",
            "fe80::1",
            "2001:db8::1",
            "2002::1",
            "::ffff:127.0.0.1")) {
      assertThat(PublicWebTarget.isPublic(InetAddress.getByName(address))).as(address).isFalse();
    }
    AtomicInteger calls = new AtomicInteger();
    WebTransport transport =
        (url, address, remaining) -> {
          calls.incrementAndGet();
          return new WebTransport.Response(
              302, Map.of("location", "http://127.0.0.1/private"), new byte[0]);
        };
    try (SafeWebFetcher fetcher =
        new SafeWebFetcher(
            host -> new InetAddress[] {InetAddress.getByName("93.184.216.34")},
            transport,
            Duration.ofSeconds(1))) {
      assertThatThrownBy(() -> fetcher.fetch("https://example.test/start"))
          .isInstanceOf(PreviewFailure.class);
      assertThat(calls.get()).isEqualTo(1);
    }
    try (SafeWebFetcher fetcher =
        new SafeWebFetcher(
            host ->
                new InetAddress[] {
                  InetAddress.getByName("93.184.216.34"), InetAddress.getByName("127.0.0.1")
                },
            (url, address, remaining) -> {
              throw new AssertionError("mixed DNS must never connect");
            },
            Duration.ofSeconds(1))) {
      assertThatThrownBy(() -> fetcher.fetch("https://example.test/"))
          .isInstanceOf(PreviewFailure.class);
    }
  }

  @Test
  void dnsIsResolvedOnlyOncePerHopAndTransportReceivesExactPinnedAddress() {
    AtomicInteger dns = new AtomicInteger();
    List<String> hosts = new ArrayList<>();
    WebTransport transport =
        (url, address, remaining) -> {
          hosts.add(url.getHost());
          assertThat(address.getHostAddress()).isEqualTo("93.184.216.34");
          return new WebTransport.Response(
              200,
              Map.of("content-type", "text/html"),
              "<title>真实标题</title>".getBytes(StandardCharsets.UTF_8));
        };
    try (SafeWebFetcher fetcher =
        new SafeWebFetcher(
            host -> {
              if (dns.incrementAndGet() > 1) {
                return new InetAddress[] {InetAddress.getLoopbackAddress()};
              }
              return new InetAddress[] {InetAddress.getByName("93.184.216.34")};
            },
            transport,
            Duration.ofSeconds(1))) {
      assertThat(fetcher.fetch("https://example.test/").bytes()).isNotEmpty();
      assertThat(dns.get()).isEqualTo(1);
      assertThat(hosts).containsExactly("example.test");
    }
  }

  @Test
  void rejectsCredentialsProtocolsPortsSpecialNamesAndNonHtmlBeforeParsing() {
    for (String url :
        List.of(
            "file:///etc/passwd",
            "http://u:p@example.com/",
            "http://example.com:8080/",
            "https://localhost/",
            "https://a.local/",
            "http://2130706433/",
            "http://127.1/",
            "http://[fe80::1%25en0]/")) {
      assertThatThrownBy(() -> PublicWebTarget.parse(url)).isInstanceOf(PreviewFailure.class);
    }
    for (Map<String, String> headers :
        List.of(
            Map.of("content-type", "application/json"),
            Map.of("content-type", "text/html", "content-encoding", "gzip"),
            Map.of("content-type", "text/html", "content-length", "2097153"))) {
      try (SafeWebFetcher fetcher =
          new SafeWebFetcher(
              host -> new InetAddress[] {InetAddress.getByName("93.184.216.34")},
              (url, address, remaining) -> new WebTransport.Response(200, headers, new byte[0]),
              Duration.ofSeconds(1))) {
        assertThatThrownBy(() -> fetcher.fetch("https://example.test"))
            .isInstanceOf(PreviewFailure.class);
      }
    }
  }

  @Test
  void totalDeadlineBoundsDnsAndTrickledResponseAcrossWholeFetch() {
    CountDownLatch blockedDns = new CountDownLatch(1);
    try (SafeWebFetcher fetcher =
        new SafeWebFetcher(
            host -> {
              blockedDns.await();
              return new InetAddress[] {InetAddress.getByName("93.184.216.34")};
            },
            (url, address, remaining) ->
                new WebTransport.Response(200, Map.of("content-type", "text/html"), new byte[0]),
            Duration.ofMillis(50))) {
      long start = System.nanoTime();
      assertThatThrownBy(() -> fetcher.fetch("https://example.test/"))
          .isInstanceOf(PreviewFailure.class);
      assertThat(Duration.ofNanos(System.nanoTime() - start)).isLessThan(Duration.ofMillis(500));
    }
  }

  @Test
  void parsesActualMetadataPrecedenceEscapesTextAndNeverLoadsExternalResources() {
    String html =
        "<title>fallback</title><meta property='og:title' content='OG"
            + " &lt;script&gt;文字&lt;/script&gt;'><meta name='twitter:title' content='Twitter'><meta"
            + " property='og:description' content='真实说明'><meta property='og:site_name'"
            + " content='站点'><meta property='og:url' content='/canonical'><meta property='og:image'"
            + " content='http://127.0.0.1/image'><script"
            + " type='application/ld+json'>{\"headline\":\"JSON title\"}</script><script>throw"
            + " Error('never run')</script>";
    WebMetadata metadata =
        new JsoupMetadataParser()
            .parse(
                html.getBytes(StandardCharsets.UTF_8),
                "text/html; charset=UTF-8",
                URI.create("https://example.test/path"));
    assertThat(metadata.title()).isEqualTo("OG <script>文字</script>");
    assertThat(metadata.description()).isEqualTo("真实说明");
    assertThat(metadata.siteName()).isEqualTo("站点");
    assertThat(metadata.canonicalUrl()).isEqualTo("https://example.test/canonical");
    assertThat(metadata.toString()).doesNotContain("127.0.0.1", "throw Error");
  }

  @Test
  void jsonLdAndOrdinaryHtmlAreRealFallbacksButMissingMetadataStaysNull() {
    JsoupMetadataParser parser = new JsoupMetadataParser();
    WebMetadata json =
        parser.parse(
            "<script type='application/ld+json'>{\"headline\":\"JSON标题\",\"description\":\"JSON说明\",\"publisher\":{\"name\":\"发布者\"}}</script>"
                .getBytes(StandardCharsets.UTF_8),
            "text/html",
            URI.create("https://example.test/"));
    assertThat(json.title()).isEqualTo("JSON标题");
    assertThat(json.siteName()).isEqualTo("发布者");
    WebMetadata empty =
        parser.parse(
            "<p>普通正文</p>".getBytes(StandardCharsets.UTF_8),
            "text/html",
            URI.create("https://example.test/"));
    assertThat(empty.title()).isNull();
    assertThat(empty.description()).isNull();
    assertThat(empty.siteName()).isNull();
  }

  @Test
  @ResourceLock(Resources.SYSTEM_PROPERTIES)
  void systemSocksCannotReplaceThePinnedDirectConnection() throws Exception {
    String oldHost = System.getProperty("socksProxyHost");
    String oldPort = System.getProperty("socksProxyPort");
    String oldBypass = System.getProperty("socksNonProxyHosts");
    HttpServer server =
        HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
    server.createContext(
        "/",
        exchange -> {
          byte[] body = "<title>direct</title>".getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().set("Content-Type", "text/html");
          exchange.sendResponseHeaders(200, body.length);
          exchange.getResponseBody().write(body);
          exchange.close();
        });
    server.start();
    try (ApachePinnedTransport transport = new ApachePinnedTransport()) {
      System.setProperty("socksProxyHost", "127.0.0.1");
      System.setProperty("socksProxyPort", "1");
      System.setProperty("socksNonProxyHosts", "");
      WebTransport.Response response =
          transport.get(
              URI.create("http://pinned.example:" + server.getAddress().getPort() + "/"),
              InetAddress.getLoopbackAddress(),
              Duration.ofSeconds(1));
      assertThat(response.status()).isEqualTo(200);
    } finally {
      for (String[] property :
          new String[][] {
            {"socksProxyHost", oldHost},
            {"socksProxyPort", oldPort},
            {"socksNonProxyHosts", oldBypass}
          }) {
        if (property[1] == null) {
          System.clearProperty(property[0]);
        } else {
          System.setProperty(property[0], property[1]);
        }
      }
      server.stop(0);
    }
  }

  @Test
  void transportDeadlineIncludesHeadersAndSlowContinuousBodyTogether() throws Exception {
    HttpServer server =
        HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
    AtomicBoolean headersSent = new AtomicBoolean();
    AtomicInteger chunksSent = new AtomicInteger();
    CompletableFuture<Void> streamFinished = new CompletableFuture<>();
    try (ScheduledExecutorService responses = Executors.newSingleThreadScheduledExecutor();
        ExecutorService requests = Executors.newVirtualThreadPerTaskExecutor();
        ApachePinnedTransport transport = new ApachePinnedTransport()) {
      // 延迟属于被测网络输入：350ms后发响应头，再每10ms发一块，完整响应需超过1秒。
      server.createContext(
          "/",
          exchange -> {
            responses.schedule(
                () -> {
                  try {
                    exchange.getResponseHeaders().set("Content-Type", "text/html");
                    exchange.sendResponseHeaders(200, 0);
                    headersSent.set(true);
                    responses.scheduleAtFixedRate(
                        () -> {
                          if (streamFinished.isDone()) {
                            return;
                          }
                          try {
                            exchange.getResponseBody().write('x');
                            exchange.getResponseBody().flush();
                            if (chunksSent.incrementAndGet() == 100) {
                              streamFinished.complete(null);
                              exchange.close();
                            }
                          } catch (IOException _) {
                            // 请求的绝对deadline会关闭socket，停止本次响应生产。
                            streamFinished.complete(null);
                            exchange.close();
                          }
                        },
                        0,
                        10,
                        TimeUnit.MILLISECONDS);
                  } catch (IOException failure) {
                    streamFinished.completeExceptionally(failure);
                    exchange.close();
                  }
                },
                350,
                TimeUnit.MILLISECONDS);
            // 保持处理器存活，直到响应结束或客户端按deadline断开。
            await().atMost(Duration.ofSeconds(2)).until(streamFinished::isDone);
          });
      server.createContext(
          "/warmup",
          exchange -> {
            exchange.getResponseHeaders().set("Content-Type", "text/html");
            exchange.sendResponseHeaders(200, -1);
            exchange.close();
          });
      server.start();
      URI uri = URI.create("http://pinned.example:" + server.getAddress().getPort() + "/");
      InetAddress address = InetAddress.getLoopbackAddress();
      // 先完成同一真实传输的初始化，deadline场景不混入首次类加载时间。
      transport.get(uri.resolve("/warmup"), address, Duration.ofSeconds(2));
      Duration deadline = Duration.ofMillis(500);
      long started = System.nanoTime();
      CompletableFuture<Throwable> outcome =
          CompletableFuture.supplyAsync(
              () -> {
                try {
                  transport.get(uri, address, deadline);
                  return null;
                } catch (Exception failure) {
                  return failure;
                }
              },
              requests);
      // 等待真实请求完成；不能用固定等待时间代替完成条件。
      await()
          .pollInterval(Duration.ofMillis(10))
          .atMost(Duration.ofSeconds(2))
          .until(outcome::isDone);
      Throwable failure = outcome.join();
      assertThat(failure).isInstanceOfAny(IOException.class, PreviewFailure.class);
      if (failure instanceof PreviewFailure previewFailure) {
        assertThat(previewFailure.getReason()).isEqualTo(PreviewError.NETWORK_ERROR);
      }
      assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofMillis(750));
      assertThat(headersSent.get()).as("request failure: %s", outcome.join()).isTrue();
      assertThat(chunksSent.get()).isPositive().isLessThan(100);
      responses.shutdownNow();
    } finally {
      server.stop(0);
    }
  }

  @Test
  void actualApacheTransportUsesPinnedAddressAndOriginalHostWithoutForwardingSecrets()
      throws Exception {
    HttpServer server =
        HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
    server.createContext(
        "/",
        exchange -> {
          assertThat(exchange.getRequestHeaders().getFirst("Host")).startsWith("pinned.example");
          assertThat(exchange.getRequestHeaders().getFirst("Authorization")).isNull();
          assertThat(exchange.getRequestHeaders().getFirst("Cookie")).isNull();
          assertThat(exchange.getRequestHeaders().getFirst("Accept-Encoding"))
              .isEqualTo("identity");
          byte[] response = "<title>stub</title>".getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().set("Content-Type", "text/html");
          exchange.sendResponseHeaders(200, response.length);
          exchange.getResponseBody().write(response);
          exchange.close();
        });
    server.start();
    try (ApachePinnedTransport transport = new ApachePinnedTransport()) {
      WebTransport.Response result =
          transport.get(
              URI.create("http://pinned.example:" + server.getAddress().getPort() + "/"),
              InetAddress.getLoopbackAddress(),
              Duration.ofSeconds(2));
      assertThat(result.status()).isEqualTo(200);
      assertThat(new String(result.bytes(), StandardCharsets.UTF_8)).contains("stub");
    } finally {
      server.stop(0);
    }
  }
}
