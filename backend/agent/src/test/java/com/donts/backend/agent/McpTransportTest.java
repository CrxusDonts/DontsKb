package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.infrastructure.mcp.transport.BoundedMcpHttpClient;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;

class McpTransportTest {
  @Test
  void rawResponsesAreBoundedBeforeJsonParsingAndCrossOriginRequestsNeverSend() throws Exception {
    var server = com.sun.net.httpserver.HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/mcp",
        e -> {
          e.sendResponseHeaders(200, 600000);
          try (var out = e.getResponseBody()) {
            out.write(new byte[600000]);
          } catch (java.io.IOException ignored) {
          }
        });
    server.start();
    URI endpoint = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/mcp");
    try (var client = BoundedMcpHttpClient.builder(endpoint, true).build()) {
      assertThatThrownBy(
              () ->
                  client.send(
                      HttpRequest.newBuilder(endpoint).build(),
                      HttpResponse.BodyHandlers.ofString()))
          .isInstanceOf(java.io.IOException.class);
      URI wrong = URI.create("http://127.0.0.1:" + (server.getAddress().getPort() + 1) + "/mcp");
      assertThatThrownBy(
              () ->
                  client.sendAsync(
                      HttpRequest.newBuilder(wrong)
                          .header("Authorization", "Bearer ephemeral-test")
                          .build(),
                      HttpResponse.BodyHandlers.ofString()))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    } finally {
      server.stop(0);
    }
  }

  @Test
  void closingAfterStreamingHeadersCancelsTheBodyWithoutWaitingForDeadline() throws Exception {
    var server = com.sun.net.httpserver.HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    var sent = new java.util.concurrent.CountDownLatch(1);
    var release = new java.util.concurrent.CountDownLatch(1);
    server.setExecutor(java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor());
    server.createContext(
        "/mcp",
        e -> {
          e.sendResponseHeaders(200, 0);
          try (var out = e.getResponseBody()) {
            out.write(new byte[] {1});
            out.flush();
            sent.countDown();
            release.await(10, java.util.concurrent.TimeUnit.SECONDS);
          } catch (Exception ignored) {
          }
        });
    server.start();
    URI endpoint = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/mcp");
    var client = BoundedMcpHttpClient.builder(endpoint, true).build();
    try {
      var response =
          client
              .sendAsync(
                  HttpRequest.newBuilder(endpoint).build(),
                  HttpResponse.BodyHandlers.ofInputStream())
              .get(5, java.util.concurrent.TimeUnit.SECONDS);
      assertThat(sent.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      assertThat(response.body().read()).isEqualTo(1);
      client.close();
      var read =
          java.util.concurrent.CompletableFuture.supplyAsync(
              () -> {
                try {
                  return response.body().read();
                } catch (java.io.IOException e) {
                  return -1;
                }
              });
      assertThat(read.get(2, java.util.concurrent.TimeUnit.SECONDS)).isEqualTo(-1);
    } finally {
      client.close();
      release.countDown();
      server.stop(0);
    }
  }

  @Test
  void authorizationIsRecheckedAfterRequestBodyPreparationImmediatelyBeforeDispatch()
      throws Exception {
    var calls = new java.util.concurrent.atomic.AtomicInteger();
    var allowed = new java.util.concurrent.atomic.AtomicBoolean(true);
    var server = com.sun.net.httpserver.HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/mcp",
        e -> {
          calls.incrementAndGet();
          e.getRequestBody().readAllBytes();
          e.sendResponseHeaders(200, 2);
          try (var out = e.getResponseBody()) {
            out.write("{}".getBytes(java.nio.charset.StandardCharsets.UTF_8));
          }
        });
    server.start();
    URI endpoint = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/mcp");
    var delegate = HttpRequest.BodyPublishers.ofString("{}");
    var body =
        new HttpRequest.BodyPublisher() {
          public long contentLength() {
            return delegate.contentLength();
          }

          public void subscribe(
              java.util.concurrent.Flow.Subscriber<? super java.nio.ByteBuffer> subscriber) {
            allowed.set(false);
            delegate.subscribe(subscriber);
          }
        };
    try (var client =
        BoundedMcpHttpClient.builder(
                endpoint,
                true,
                () -> {
                  if (!allowed.get()) throw new IllegalStateException("revoked");
                })
            .build()) {
      assertThatThrownBy(
              () ->
                  client.send(
                      HttpRequest.newBuilder(endpoint).POST(body).build(),
                      HttpResponse.BodyHandlers.ofString()))
          .isInstanceOf(java.io.IOException.class);
      assertThat(calls.get()).isZero();
    } finally {
      server.stop(0);
    }
  }
}
