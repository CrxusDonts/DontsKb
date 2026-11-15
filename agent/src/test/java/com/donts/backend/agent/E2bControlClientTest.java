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
    var control = new E2bControlClient(connections, http);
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
    var control = new E2bControlClient(connections, http);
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
    var control = new E2bControlClient(connections, http);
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
      E2bControlClient control = new E2bControlClient(connections, http);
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
    E2bControlClient control = new E2bControlClient(connections, http);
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
    var control = new E2bControlClient(connections, http);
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
    var control = new E2bControlClient(connections, http);
    try {
      assertThat(control.inspect("owner", "version", "original")).isEqualTo(end);
      assertThat(calls).containsExactly("GET /sandboxes/original");
    } finally {
      control.close();
    }
  }
}
