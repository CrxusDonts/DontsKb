package com.donts.backend.agent.infrastructure.content.render;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bControlClient;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxExecutionTemplate;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxSessionSpec;
import io.agentscope.extensions.sandbox.e2b.E2bSandboxState;
import io.agentscope.harness.agent.sandbox.ExecResult;
import io.agentscope.harness.agent.sandbox.Sandbox;
import io.agentscope.harness.agent.sandbox.SandboxException;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.ArrayList;
import java.util.List;
import okhttp3.*;
import okio.Buffer;
import org.junit.jupiter.api.Test;

class SandboxTemplateTransportTest {
  static SandboxExecutionTemplate program() {
    return SandboxExecutionTemplate.builder()
        .id("diagram-render")
        .command(
            "umask 077; timeout --signal=KILL 30s node /opt/dontskb-render/render.cjs < /tmp/dontskb-render-input.json > /tmp/dontskb-render-result.json")
        .inputFile("/tmp/dontskb-render-input.json")
        .outputFile("/tmp/dontskb-render-result.json")
        .maximumBytes(30 * 1024 * 1024)
        .commandTimeoutSeconds(35)
        .build();
  }

  @Test
  void remoteTimeoutIsEnvironmentFailureAndDoesNotDemandSourceCorrection() throws Exception {
    Sandbox sandbox = mock(Sandbox.class);
    E2bSandboxState state = new E2bSandboxState();
    state.setSandboxId("owned-render");
    state.setSandboxDomain("e2b.app");
    state.setEnvdAccessToken("test-only");
    when(sandbox.getState()).thenReturn(state);
    when(sandbox.exec(isNull(), anyString(), anyInt()))
        .thenThrow(new SandboxException.ExecTimeoutException("fixed", 35));
    OkHttpClient http =
        new OkHttpClient.Builder()
            .addInterceptor(
                chain ->
                    new Response.Builder()
                        .request(chain.request())
                        .protocol(Protocol.HTTP_1_1)
                        .code(200)
                        .message("test")
                        .body(ResponseBody.create("[]", MediaType.get("application/json")))
                        .build())
            .build();
    SandboxSessionSpec spec =
        SandboxSessionSpec.builder()
            .ownerId("owner")
            .credentialVersion("version")
            .operationId("operation")
            .deadline(Instant.now().plusSeconds(90))
            .mayCreate(true)
            .build();
    E2bExecutionSession session =
        new E2bExecutionSession(
            sandbox, null, http, mock(E2bControlClient.class), "test-only", spec);
    try {
      E2bRuntime runtime = mock(E2bRuntime.class);
      when(runtime.credentialVersion(any(), any())).thenReturn("version");
      when(runtime.prepare(any())).thenReturn(session);
      E2bArtifactRenderer renderer = new E2bArtifactRenderer(runtime);
      assertThatThrownBy(
              () ->
                  renderer.render(
                      com.donts.backend.agent.ToolServiceFixtures.lease(),
                      ArtifactKind.MERMAID,
                      new ValidatedSource("graph TD; A-->B", List.of(), List.of())))
          .isInstanceOfSatisfying(
              ArtifactSourceException.class,
              failure -> assertThat(failure.getIssue().code()).isEqualTo("RENDER_TIMEOUT"));
    } finally {
      http.dispatcher().executorService().shutdown();
      http.connectionPool().evictAll();
    }
  }

  @Test
  void sourceIsDataOnlyAndLargeResultDoesNotUseTruncatedSdkStdout() throws Exception {
    Sandbox sandbox = mock(Sandbox.class);
    E2bSandboxState state = new E2bSandboxState();
    state.setSandboxId("owned-render");
    state.setSandboxDomain("e2b.app");
    state.setEnvdAccessToken("test-envd-only");
    when(sandbox.getState()).thenReturn(state);
    when(sandbox.exec(isNull(), anyString(), anyInt()))
        .thenReturn(new ExecResult(0, "", "", false));
    String input = "{\"source\":\"$(never-execute) ' ; rm anything\"}";
    String output = "x".repeat(600_000);
    List<Request> requests = new ArrayList<>();
    OkHttpClient http =
        new OkHttpClient.Builder()
            .addInterceptor(
                chain -> {
                  Request request = chain.request();
                  requests.add(request);
                  assertThat(request.header("X-API-Key")).isNull();
                  assertThat(request.header("X-Access-Token")).isEqualTo("test-envd-only");
                  assertThat(request.url().host()).isEqualTo("49983-owned-render.e2b.app");
                  if (request.method().equals("POST")) {
                    Buffer bytes = new Buffer();
                    request.body().writeTo(bytes);
                    assertThat(bytes.readUtf8()).contains(input);
                    assertThat(request.url().queryParameter("path"))
                        .isEqualTo("/tmp/dontskb-render-input.json");
                  } else {
                    assertThat(request.url().queryParameter("path"))
                        .isEqualTo("/tmp/dontskb-render-result.json");
                  }
                  return new Response.Builder()
                      .request(request)
                      .protocol(Protocol.HTTP_1_1)
                      .code(200)
                      .message("OK")
                      .body(
                          ResponseBody.create(
                              request.method().equals("GET") ? output : "[]",
                              MediaType.get("application/json")))
                      .build();
                })
            .build();
    SandboxSessionSpec spec =
        SandboxSessionSpec.builder()
            .ownerId("owner")
            .credentialVersion("version")
            .operationId("operation")
            .deadline(Instant.now().plusSeconds(90))
            .mayCreate(true)
            .build();
    E2bExecutionSession session =
        new E2bExecutionSession(
            sandbox, null, http, mock(E2bControlClient.class), "test-only", spec);
    try {
      assertThat(
              new String(
                  session.execute(program(), input.getBytes(StandardCharsets.UTF_8)),
                  StandardCharsets.UTF_8))
          .isEqualTo(output);
      verify(sandbox)
          .exec(
              isNull(),
              eq(
                  "umask 077; timeout --signal=KILL 30s node /opt/dontskb-render/render.cjs < /tmp/dontskb-render-input.json > /tmp/dontskb-render-result.json"),
              eq(35));
      assertThat(requests).hasSize(2);
    } finally {
      http.dispatcher().executorService().shutdown();
      http.connectionPool().evictAll();
    }
  }

  @Test
  void nonzeroProgramExecutionPreservesExitCodeAndRedactsSecretsInCause() throws Exception {
    String apiKey = "e2b-live-api-key-secret-value";
    String envdToken = "envd-live-access-token-secret";
    Sandbox sandbox = mock(Sandbox.class);
    E2bSandboxState state = new E2bSandboxState();
    state.setSandboxId("owned-render");
    state.setSandboxDomain("e2b.app");
    state.setEnvdAccessToken(envdToken);
    when(sandbox.getState()).thenReturn(state);
    when(sandbox.exec(isNull(), anyString(), anyInt()))
        .thenReturn(
            new ExecResult(
                1,
                "stdout leaked " + envdToken,
                "Error: Cannot find module 'playwright' key="
                    + apiKey
                    + " Authorization: Bearer bearer-secret-123 "
                    + "z".repeat(600),
                false))
        .thenThrow(
            new SandboxException.ExecException(
                137, "", "Killed by OOM with " + apiKey + " and " + envdToken));
    OkHttpClient http =
        new OkHttpClient.Builder()
            .addInterceptor(
                chain ->
                    new Response.Builder()
                        .request(chain.request())
                        .protocol(Protocol.HTTP_1_1)
                        .code(200)
                        .message("OK")
                        .body(ResponseBody.create("[]", MediaType.get("application/json")))
                        .build())
            .build();
    SandboxSessionSpec spec =
        SandboxSessionSpec.builder()
            .ownerId("owner")
            .credentialVersion("version")
            .operationId("operation")
            .deadline(Instant.now().plusSeconds(90))
            .mayCreate(true)
            .build();
    E2bExecutionSession session =
        new E2bExecutionSession(sandbox, null, http, mock(E2bControlClient.class), apiKey, spec);
    try {
      assertThatThrownBy(() -> session.execute(program(), "{}".getBytes(StandardCharsets.UTF_8)))
          .isInstanceOfSatisfying(
              SandboxFailure.class,
              failure -> {
                assertThat(failure.getCode()).isEqualTo("sandbox_program_failed");
                assertThat(failure.getMessage()).isEqualTo("sandbox_program_failed");
                assertThat(failure.getCause())
                    .isInstanceOfSatisfying(
                        SandboxException.ExecException.class,
                        exec -> {
                          assertThat(exec.getExitCode()).isEqualTo(1);
                          assertThat(exec.getStderr())
                              .contains("Cannot find module 'playwright'")
                              .contains("[redacted]")
                              .doesNotContain(apiKey, envdToken, "bearer-secret-123");
                          assertThat(exec.getStderr().length()).isLessThanOrEqualTo(400);
                          assertThat(exec.getStdout())
                              .contains("[redacted]")
                              .doesNotContain(envdToken);
                        });
              });

      assertThatThrownBy(() -> session.execute(program(), "{}".getBytes(StandardCharsets.UTF_8)))
          .isInstanceOfSatisfying(
              SandboxFailure.class,
              failure -> {
                assertThat(failure.getCode()).isEqualTo("sandbox_program_failed");
                assertThat(failure.getCause())
                    .isInstanceOfSatisfying(
                        SandboxException.ExecException.class,
                        exec -> {
                          assertThat(exec.getExitCode()).isEqualTo(137);
                          assertThat(exec.getStderr())
                              .contains("Killed by OOM")
                              .contains("[redacted]")
                              .doesNotContain(apiKey, envdToken);
                        });
              });
    } finally {
      http.dispatcher().executorService().shutdown();
      http.connectionPool().evictAll();
    }
  }
}
