package com.donts.backend.agent.infrastructure.engine.observability;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.net.httpserver.HttpServer;
import io.opentelemetry.api.trace.Span;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class LangfuseOtlpExporterHttpTest {

  @Test
  void exportsProtobufSpansWithLangfuseHeadersOverHttp() throws Exception {
    CountDownLatch received = new CountDownLatch(1);
    AtomicReference<String> method = new AtomicReference<>();
    AtomicReference<String> path = new AtomicReference<>();
    AtomicReference<String> auth = new AtomicReference<>();
    AtomicReference<String> ingestionVersion = new AtomicReference<>();
    AtomicReference<String> contentType = new AtomicReference<>();
    AtomicReference<byte[]> body = new AtomicReference<>();

    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/api/public/otel/v1/traces",
        exchange -> {
          method.set(exchange.getRequestMethod());
          path.set(exchange.getRequestURI().getPath());
          auth.set(exchange.getRequestHeaders().getFirst("Authorization"));
          ingestionVersion.set(
              exchange.getRequestHeaders().getFirst("x-langfuse-ingestion-version"));
          contentType.set(exchange.getRequestHeaders().getFirst("Content-Type"));
          body.set(exchange.getRequestBody().readAllBytes());
          exchange.sendResponseHeaders(200, -1);
          exchange.close();
          received.countDown();
        });
    server.start();
    try {
      LangfuseTracingProperties properties = new LangfuseTracingProperties();
      properties.setEnabled(Boolean.TRUE);
      properties.setBaseUrl("http://127.0.0.1:" + server.getAddress().getPort());
      properties.setPublicKey("pk-lf-local");
      properties.setSecretKey("sk-lf-local");
      properties.setEnvironment("test-env");
      properties.setScheduleDelay(Duration.ofMillis(100));
      properties.setExportTimeout(Duration.ofSeconds(5));

      try (LangfuseSdkHandle handle = LangfuseSdkHandle.create(properties, true)) {
        assertThat(handle.isEnabled()).isTrue();
        Span span =
            handle
                .openTelemetry()
                .getTracer("com.donts.backend.agent")
                .spanBuilder("dontskb.test.trace")
                .startSpan();
        span.setAttribute("langfuse.user.id", "owner-1");
        span.end();
        assertThat(handle.forceFlush(Duration.ofSeconds(5))).isTrue();
      }

      assertThat(received.await(5, TimeUnit.SECONDS)).isTrue();
      assertThat(method.get()).isEqualTo("POST");
      assertThat(path.get()).isEqualTo("/api/public/otel/v1/traces");
      String expectedAuth =
          "Basic "
              + Base64.getEncoder()
                  .encodeToString("pk-lf-local:sk-lf-local".getBytes(StandardCharsets.UTF_8));
      assertThat(auth.get()).isEqualTo(expectedAuth);
      assertThat(ingestionVersion.get()).isEqualTo("4");
      assertThat(contentType.get()).contains("application/x-protobuf");
      assertThat(body.get()).isNotEmpty();
    } finally {
      server.stop(0);
    }
  }

  @Test
  void degradesToNoopWhenBaseUrlInvalidOrEndpointReturnsServerError() throws IOException {
    LangfuseTracingProperties invalid = new LangfuseTracingProperties();
    invalid.setEnabled(Boolean.TRUE);
    invalid.setBaseUrl("http://cloud.langfuse.com");
    invalid.setPublicKey("pk-lf-local");
    invalid.setSecretKey("sk-lf-local");

    try (LangfuseSdkHandle handle = LangfuseSdkHandle.create(invalid, false)) {
      assertThat(handle.isEnabled()).isFalse();
    }

    HttpServer failingServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    failingServer.createContext(
        "/api/public/otel/v1/traces",
        exchange -> {
          exchange.getRequestBody().readAllBytes();
          exchange.sendResponseHeaders(500, -1);
          exchange.close();
        });
    failingServer.start();
    try {
      LangfuseTracingProperties properties = new LangfuseTracingProperties();
      properties.setEnabled(Boolean.TRUE);
      properties.setBaseUrl("http://127.0.0.1:" + failingServer.getAddress().getPort());
      properties.setPublicKey("pk-lf-local");
      properties.setSecretKey("sk-lf-local");
      properties.setScheduleDelay(Duration.ofMillis(100));
      properties.setExportTimeout(Duration.ofSeconds(2));

      try (LangfuseSdkHandle handle = LangfuseSdkHandle.create(properties, true)) {
        Span span =
            handle
                .openTelemetry()
                .getTracer("com.donts.backend.agent")
                .spanBuilder("dontskb.test.failing")
                .startSpan();
        span.end();
        // 服务端 500 绝不可向业务抛异常。
        handle.forceFlush(Duration.ofSeconds(3));
      }
    } finally {
      failingServer.stop(0);
    }
  }
}
