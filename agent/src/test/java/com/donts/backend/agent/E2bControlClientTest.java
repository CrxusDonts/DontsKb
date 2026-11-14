package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bControlClient;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxProperties;
import java.util.ArrayList;
import java.util.List;
import okhttp3.*;
import org.junit.jupiter.api.Test;

class E2bControlClientTest {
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
    var properties = new SandboxProperties();
    properties.setE2bApiKey("test-only");
    var control = new E2bControlClient(properties, http);
    try {
      Thread.currentThread().interrupt();
      control.cleanup("operation", null);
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
    var properties = new SandboxProperties();
    properties.setE2bApiKey("test-only");
    var control = new E2bControlClient(properties, http);
    try {
      assertThatCode(() -> control.cleanup("operation", "original")).doesNotThrowAnyException();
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
      SandboxProperties properties = new SandboxProperties();
      properties.setE2bApiKey("test-only");
      E2bControlClient control = new E2bControlClient(properties, http);
      assertThatCode(() -> control.cleanup("operation", "original-instance"))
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
    SandboxProperties properties = new SandboxProperties();
    properties.setE2bApiKey("test-only");
    E2bControlClient control = new E2bControlClient(properties, http);
    try {
      Thread.currentThread().interrupt();
      control.cleanup("owned-operation", "known-sandbox");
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
}
