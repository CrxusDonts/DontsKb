package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bControlClient;
import java.util.ArrayList;
import java.util.List;
import okhttp3.*;
import org.junit.jupiter.api.Test;

class E2bControlClientTest {
  @Test
  void disabledServiceStillCleansTheOriginalVersionButCannotRenew() {
    var connections = ToolServiceFixtures.connections("old-owner-key", "old-template");
    org.mockito.Mockito.doThrow(
            new com.donts.backend.common.error.BusinessException(
                com.donts.backend.common.error.ErrorCode.DEPENDENCY_UNAVAILABLE))
        .when(connections)
        .pinned(
            org.mockito.ArgumentMatchers.anyString(),
            org.mockito.ArgumentMatchers.any(),
            org.mockito.ArgumentMatchers.anyString());
    var seen = new ArrayList<String>();
    var http =
        new OkHttpClient.Builder()
            .addInterceptor(
                chain -> {
                  var request = chain.request();
                  assertThat(request.header("X-API-Key")).isEqualTo("old-owner-key");
                  seen.add(request.method());
                  return new Response.Builder()
                      .request(request)
                      .protocol(Protocol.HTTP_1_1)
                      .code(request.method().equals("DELETE") ? 204 : 404)
                      .message("fixture")
                      .body(ResponseBody.create("", MediaType.get("application/json")))
                      .build();
                })
            .build();
    var control =
        new E2bControlClient(
            connections,
            http,
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
    try {
      assertThatThrownBy(() -> control.renew("owner", "old-version", "original", 60))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      assertThat(seen).isEmpty();
      control.kill("owner", "old-version", "original");
      assertThat(seen).containsExactly("DELETE", "GET");
      org.mockito.Mockito.verify(connections, org.mockito.Mockito.atLeastOnce())
          .forCleanup(
              "owner",
              com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider.E2B,
              "old-version");
    } finally {
      control.close();
    }
  }

  @Test
  void unknownCreationCleanupClearsInterruptionAndOnlyRemovesTheOwnedOperation() {
    var seen = new java.util.ArrayList<String>();
    var catalog = new java.util.concurrent.atomic.AtomicInteger();
    var http =
        new OkHttpClient.Builder()
            .addInterceptor(
                chain -> {
                  assertThat(Thread.currentThread().isInterrupted()).isFalse();
                  var request = chain.request();
                  seen.add(request.method() + " " + request.url().encodedPath());
                  boolean list = request.url().encodedPath().equals("/v2/sandboxes");
                  String body =
                      list && catalog.incrementAndGet() == 1
                          ? "[{\"sandboxID\":\"owned\",\"metadata\":{\"dontskb_operation\":\"operation\",\"dontskb_role\":\"agent-code-v1\"}},{\"sandboxID\":\"other\",\"metadata\":{\"dontskb_operation\":\"other-operation\",\"dontskb_role\":\"agent-code-v1\"}}]"
                          : "[]";
                  return new Response.Builder()
                      .request(request)
                      .protocol(Protocol.HTTP_1_1)
                      .code(list ? 200 : request.method().equals("DELETE") ? 204 : 404)
                      .message("test")
                      .body(ResponseBody.create(body, MediaType.get("application/json")))
                      .build();
                })
            .build();
    var connections = com.donts.backend.agent.ToolServiceFixtures.connections();
    var control =
        new E2bControlClient(
            connections,
            http,
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
    try {
      Thread.currentThread().interrupt();
      control.cleanup("owner", "version", "operation", null);
      assertThat(Thread.currentThread().isInterrupted()).isTrue();
      assertThat(seen)
          .containsExactly(
              "GET /v2/sandboxes",
              "DELETE /sandboxes/owned",
              "GET /sandboxes/owned",
              "GET /v2/sandboxes");
    } finally {
      Thread.interrupted();
      control.close();
    }
  }

  @Test
  void failedDeleteResponseStillChecksIfTheOriginalIdIsAlreadyAbsent() {
    var http =
        new OkHttpClient.Builder()
            .addInterceptor(
                chain ->
                    new Response.Builder()
                        .request(chain.request())
                        .protocol(Protocol.HTTP_1_1)
                        .code(chain.request().method().equals("DELETE") ? 500 : 404)
                        .message("test")
                        .body(ResponseBody.create("", MediaType.get("application/json")))
                        .build())
            .build();
    var connections = com.donts.backend.agent.ToolServiceFixtures.connections();
    var control =
        new E2bControlClient(
            connections,
            http,
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
    try {
      assertThatCode(() -> control.cleanup("owner", "version", "operation", "original"))
          .doesNotThrowAnyException();
    } finally {
      control.close();
    }
  }

  @Test
  void lostDeleteResponseStillVerifiesTheOriginalInstance() {
    List<String> methods = new ArrayList<>();
    OkHttpClient http =
        new OkHttpClient.Builder()
            .addInterceptor(
                chain -> {
                  Request request = chain.request();
                  methods.add(request.method());
                  if (request.method().equals("DELETE")) {
                    throw new java.io.IOException("response lost");
                  }
                  return new Response.Builder()
                      .request(request)
                      .protocol(Protocol.HTTP_1_1)
                      .code(404)
                      .message("absent")
                      .body(ResponseBody.create("", MediaType.get("application/json")))
                      .build();
                })
            .build();
    try {
      var connections = com.donts.backend.agent.ToolServiceFixtures.connections();
      E2bControlClient control =
          new E2bControlClient(
              connections,
              http,
              owner ->
                  com.donts.backend.agent.infrastructure.serviceconfig
                      .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
      assertThatCode(() -> control.cleanup("owner", "version", "operation", "original-instance"))
          .doesNotThrowAnyException();
      assertThat(methods).containsExactly("DELETE", "GET");
    } finally {
      http.dispatcher().executorService().shutdown();
      http.connectionPool().evictAll();
    }
  }

  @Test
  void cleanupKillsKnownIdEvenWhenItIsNotInCatalogAndConfirmsAbsence() {
    List<Request> calls = new ArrayList<>();
    OkHttpClient http =
        new OkHttpClient.Builder()
            .addInterceptor(
                chain -> {
                  Request request = chain.request();
                  calls.add(request);
                  assertThat(request.header("X-API-Key")).isEqualTo("test-only");
                  int status = request.method().equals("GET") ? 404 : 204;
                  return new Response.Builder()
                      .request(request)
                      .protocol(Protocol.HTTP_1_1)
                      .code(status)
                      .message("test")
                      .body(ResponseBody.create("", MediaType.get("application/json")))
                      .build();
                })
            .build();
    var connections = com.donts.backend.agent.ToolServiceFixtures.connections();
    E2bControlClient control =
        new E2bControlClient(
            connections,
            http,
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
    try {
      Thread.currentThread().interrupt();
      control.cleanup("owner", "version", "owned-operation", "known-sandbox");
      assertThat(Thread.currentThread().isInterrupted()).isTrue();
      assertThat(calls).extracting(Request::method).containsExactly("DELETE", "GET");
      assertThat(calls)
          .allSatisfy(
              request ->
                  assertThat(request.url().encodedPath()).isEqualTo("/sandboxes/known-sandbox"));
    } finally {
      Thread.interrupted();
      http.dispatcher().executorService().shutdown();
      http.connectionPool().evictAll();
    }
  }

  @Test
  void renewalLossVerifiesOriginalSandboxAndItsNewExpiration() throws Exception {
    List<String> calls = new ArrayList<>();
    var end = java.time.Instant.now().plusSeconds(580);
    OkHttpClient http =
        new OkHttpClient.Builder()
            .addInterceptor(
                chain -> {
                  var request = chain.request();
                  calls.add(request.method() + " " + request.url().encodedPath());
                  if (request.method().equals("POST")) {
                    var buffer = new okio.Buffer();
                    request.body().writeTo(buffer);
                    assertThat(buffer.readUtf8()).contains("\"timeout\":600");
                    throw new java.io.IOException("response lost after update");
                  }
                  return new Response.Builder()
                      .request(request)
                      .protocol(Protocol.HTTP_1_1)
                      .code(200)
                      .message("ok")
                      .body(
                          ResponseBody.create(
                              "{\"sandboxID\":\"original\",\"state\":\"running\",\"endAt\":\""
                                  + end
                                  + "\"}",
                              MediaType.get("application/json")))
                      .build();
                })
            .build();
    var connections = com.donts.backend.agent.ToolServiceFixtures.connections();
    var control =
        new E2bControlClient(
            connections,
            http,
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
    try {
      assertThat(control.renew("owner", "version", "original", 600)).isEqualTo(end);
      assertThat(calls)
          .containsExactly("POST /sandboxes/original/timeout", "GET /sandboxes/original");
    } finally {
      control.close();
    }
  }

  @Test
  void connectVerificationChecksTheOriginalRunningInstanceAndEndAt() throws Exception {
    List<String> calls = new ArrayList<>();
    var end = java.time.Instant.now().plusSeconds(500);
    OkHttpClient http =
        new OkHttpClient.Builder()
            .addInterceptor(
                chain -> {
                  var request = chain.request();
                  calls.add(request.method() + " " + request.url().encodedPath());
                  return new Response.Builder()
                      .request(request)
                      .protocol(Protocol.HTTP_1_1)
                      .code(200)
                      .message("ok")
                      .body(
                          ResponseBody.create(
                              "{\"sandboxID\":\"original\",\"state\":\"running\",\"endAt\":\""
                                  + end
                                  + "\"}",
                              MediaType.get("application/json")))
                      .build();
                })
            .build();
    var connections = com.donts.backend.agent.ToolServiceFixtures.connections();
    var control =
        new E2bControlClient(
            connections,
            http,
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
    try {
      assertThat(control.inspect("owner", "version", "original")).isEqualTo(end);
      assertThat(calls).containsExactly("GET /sandboxes/original");
    } finally {
      control.close();
    }
  }

  @Test
  void inspectAndFindCreationRetryOnceAfterTransientSocketException() {
    var end = java.time.Instant.now().plusSeconds(500);
    var inspectCalls = new java.util.concurrent.atomic.AtomicInteger();
    var listCalls = new java.util.concurrent.atomic.AtomicInteger();
    OkHttpClient http =
        new OkHttpClient.Builder()
            .addInterceptor(
                chain -> {
                  var request = chain.request();
                  if (request.url().encodedPath().equals("/sandboxes/original")) {
                    if (inspectCalls.getAndIncrement() == 0) {
                      throw new java.net.SocketException("Connection reset");
                    }
                    return new Response.Builder()
                        .request(request)
                        .protocol(Protocol.HTTP_1_1)
                        .code(200)
                        .message("ok")
                        .body(
                            ResponseBody.create(
                                "{\"sandboxID\":\"original\",\"state\":\"running\",\"endAt\":\""
                                    + end
                                    + "\"}",
                                MediaType.get("application/json")))
                        .build();
                  }
                  if (listCalls.getAndIncrement() == 0) {
                    throw new java.net.SocketException("Broken pipe");
                  }
                  return new Response.Builder()
                      .request(request)
                      .protocol(Protocol.HTTP_1_1)
                      .code(200)
                      .message("ok")
                      .body(
                          ResponseBody.create(
                              "[{\"sandboxID\":\"found-1\",\"metadata\":{\"dontskb_operation\":\"op-1\",\"dontskb_role\":\"agent-code-v1\"}}]",
                              MediaType.get("application/json")))
                      .build();
                })
            .build();
    var connections = com.donts.backend.agent.ToolServiceFixtures.connections();
    var control =
        new E2bControlClient(
            connections,
            http,
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
    try {
      assertThat(control.inspect("owner", "version", "original")).isEqualTo(end);
      assertThat(inspectCalls).hasValue(2);
      assertThat(control.findCreation("owner", "version", "op-1"))
          .extracting(com.donts.backend.agent.application.sandbox.dto.RemoteSandboxRef::id)
          .containsExactly("found-1");
      assertThat(listCalls).hasValue(2);
    } finally {
      control.close();
    }
  }

  @Test
  void controlClientRoutesRequestsThroughProxyWhenConfigured() {
    var end = java.time.Instant.now().plusSeconds(400);
    var seenUrls = new ArrayList<String>();
    var connections = com.donts.backend.agent.ToolServiceFixtures.connections();
    OkHttpClient http =
        new OkHttpClient.Builder()
            .addInterceptor(
                chain -> {
                  Request request = chain.request();
                  seenUrls.add(request.method() + " " + request.url());
                  assertThat(request.header("X-Proxy-Authorization"))
                      .isEqualTo("Bearer e2b-proxy-token");
                  assertThat(request.header("X-API-Key")).isEqualTo("test-only");
                  String target = request.url().queryParameter("url");
                  assertThat(target).isNotNull();
                  String body;
                  int code;
                  if (request.method().equals("DELETE")) {
                    code = 204;
                    body = "";
                  } else if (request.method().equals("POST") && target.endsWith("/timeout")) {
                    code = 204;
                    body = "";
                  } else if (target.contains("/v2/sandboxes")) {
                    code = 200;
                    body =
                        "[{\"sandboxID\":\"sbx-1\",\"metadata\":{\"dontskb_operation\":\"op-proxy\",\"dontskb_role\":\"agent-code-v1\"}}]";
                  } else if (seenUrls.stream().anyMatch(entry -> entry.startsWith("DELETE "))) {
                    code = 404;
                    body = "";
                  } else {
                    code = 200;
                    body =
                        "{\"sandboxID\":\"sbx-1\",\"state\":\"running\",\"endAt\":\"" + end + "\"}";
                  }
                  return new Response.Builder()
                      .request(request)
                      .protocol(Protocol.HTTP_1_1)
                      .code(code)
                      .message("ok")
                      .body(ResponseBody.create(body, MediaType.get("application/json")))
                      .build();
                })
            .build();
    var control =
        new E2bControlClient(
            connections,
            http,
            owner ->
                java.util.Optional.of(
                    new com.donts.backend.common.net.OutboundProxyConfig(
                        "https://proxy.example.com", "e2b-proxy-token")));
    try {
      assertThat(control.findCreation("owner", "version", "op-proxy"))
          .extracting(com.donts.backend.agent.application.sandbox.dto.RemoteSandboxRef::id)
          .containsExactly("sbx-1");
      assertThat(control.renew("owner", "version", "sbx-1", 400)).isEqualTo(end);
      control.kill("owner", "version", "sbx-1");
      assertThat(seenUrls)
          .allSatisfy(
              url ->
                  assertThat(url)
                      .contains("https://proxy.example.com/proxy?url=https%3A%2F%2Fapi.e2b.app"));
    } finally {
      control.close();
    }
  }

  @Test
  void proxyRelayInterceptorAndTransportTrackerSupportE2bControlAndEnvd() throws Exception {
    com.sun.net.httpserver.HttpServer proxyServer =
        com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
    var serverExecutor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor();
    proxyServer.setExecutor(serverExecutor);
    record Captured(
        String method,
        String uri,
        String proxyAuth,
        String auth,
        String accessToken,
        String apiKey) {}
    var seen = new java.util.concurrent.CopyOnWriteArrayList<Captured>();
    proxyServer.createContext(
        "/proxy",
        exchange -> {
          try (exchange) {
            seen.add(
                new Captured(
                    exchange.getRequestMethod(),
                    exchange.getRequestURI().toString(),
                    exchange.getRequestHeaders().getFirst("X-Proxy-Authorization"),
                    exchange.getRequestHeaders().getFirst("Authorization"),
                    exchange.getRequestHeaders().getFirst("X-Access-Token"),
                    exchange.getRequestHeaders().getFirst("X-API-Key")));
            byte[] ok = "{}".getBytes(java.nio.charset.StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, ok.length);
            exchange.getResponseBody().write(ok);
          }
        });
    proxyServer.start();
    try {
      var relay =
          new com.donts.backend.agent.infrastructure.sandbox.e2b.E2bProxyRelayInterceptor(
              new com.donts.backend.common.net.OutboundProxyConfig(
                  "http://127.0.0.1:" + proxyServer.getAddress().getPort(), "relay-tok"));
      var tracker = new com.donts.backend.agent.infrastructure.sandbox.e2b.E2bTransportTracker();
      OkHttpClient client =
          new OkHttpClient.Builder()
              .proxy(java.net.Proxy.NO_PROXY)
              .eventListener(tracker)
              .addInterceptor(relay)
              .build();

      Request envdReq =
          new Request.Builder()
              .url("https://49983-sbx123.e2b.app/process.Process/Start")
              .header("Authorization", "Basic dXNlcjo=")
              .header("X-Access-Token", "envd-tok")
              .post(RequestBody.create("{}", MediaType.get("application/json")))
              .build();
      try (Response ignored = client.newCall(envdReq).execute()) {
        assertThat(tracker.isCreationRequestSent()).isFalse();
      }

      Request createReq =
          new Request.Builder()
              .url("https://api.e2b.app/sandboxes")
              .header("X-API-Key", "e2b-secret")
              .post(RequestBody.create("{}", MediaType.get("application/json")))
              .build();
      try (Response ignored = client.newCall(createReq).execute()) {
        assertThat(tracker.isCreationRequestSent()).isTrue();
      }

      assertThat(seen).hasSize(2);
      assertThat(seen.get(0).uri())
          .isEqualTo("/proxy?url=https%3A%2F%2F49983-sbx123.e2b.app%2Fprocess.Process%2FStart");
      assertThat(seen.get(0).proxyAuth()).isEqualTo("Bearer relay-tok");
      assertThat(seen.get(0).auth()).isEqualTo("Basic dXNlcjo=");
      assertThat(seen.get(0).accessToken()).isEqualTo("envd-tok");
      assertThat(seen.get(1).uri()).isEqualTo("/proxy?url=https%3A%2F%2Fapi.e2b.app%2Fsandboxes");
      assertThat(seen.get(1).apiKey()).isEqualTo("e2b-secret");

      Request disallowed = new Request.Builder().url("https://evil.example.com/sandboxes").build();
      assertThatThrownBy(() -> client.newCall(disallowed).execute())
          .isInstanceOf(java.io.IOException.class)
          .hasMessageContaining("Unexpected sandbox relay destination");
    } finally {
      proxyServer.stop(0);
      serverExecutor.close();
    }
  }
}
