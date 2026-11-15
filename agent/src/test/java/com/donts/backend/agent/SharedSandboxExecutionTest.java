package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bControlClient;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxExecutionTemplate;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxSessionSpec;
import io.agentscope.extensions.sandbox.e2b.E2bSandboxState;
import io.agentscope.harness.agent.sandbox.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import okhttp3.*;
import okio.Buffer;
import org.junit.jupiter.api.Test;

class SharedSandboxExecutionTest {
  @Test
  void connectionStateIsRedactedFromBothTheRequestAndItsBuilder() {
    var builder =
        SandboxSessionSpec.builder()
            .ownerId("owner")
            .credentialVersion("version")
            .operationId("operation")
            .deadline(Instant.now().plusSeconds(60))
            .serializedState("PRIVATE_ENVD_CONNECTION_STATE");
    assertThat(builder.build().toString()).doesNotContain("PRIVATE_ENVD_CONNECTION_STATE");
    assertThat(builder.toString()).doesNotContain("PRIVATE_ENVD_CONNECTION_STATE");
  }

  @Test
  void anyPredefinedProgramUsesBinaryFilesWithoutPuttingSourceIntoTheCommand() throws Exception {
    Sandbox sdk = mock(Sandbox.class);
    E2bSandboxState state = new E2bSandboxState();
    state.setSandboxId("owned-session");
    state.setSandboxDomain("e2b.app");
    state.setEnvdAccessToken("test-envd");
    when(sdk.getState()).thenReturn(state);
    when(sdk.exec(isNull(), anyString(), anyInt())).thenReturn(new ExecResult(0, "", "", false));
    byte[] input = "中文输入 $(never-execute) ' ; ".repeat(30000).getBytes(StandardCharsets.UTF_8);
    byte[] output = "中文结果".repeat(160000).getBytes(StandardCharsets.UTF_8);
    List<Request> calls = new ArrayList<>();
    OkHttpClient http =
        new OkHttpClient.Builder()
            .addInterceptor(
                chain -> {
                  Request request = chain.request();
                  calls.add(request);
                  assertThat(request.header("X-API-Key")).isNull();
                  assertThat(request.header("X-Access-Token")).isEqualTo("test-envd");
                  assertThat(request.url().host()).isEqualTo("49983-owned-session.e2b.app");
                  if (request.method().equals("POST")) {
                    Buffer body = new Buffer();
                    request.body().writeTo(body);
                    assertThat(body.readByteArray()).containsSubsequence(input);
                    assertThat(request.url().queryParameter("path")).isEqualTo("/tmp/input.json");
                  } else {
                    assertThat(request.url().queryParameter("path")).isEqualTo("/tmp/output.json");
                  }
                  return new Response.Builder()
                      .request(request)
                      .protocol(Protocol.HTTP_1_1)
                      .code(200)
                      .message("test")
                      .body(
                          ResponseBody.create(
                              request.method().equals("GET") ? output : new byte[0],
                              MediaType.get("application/octet-stream")))
                      .build();
                })
            .build();
    SandboxSessionSpec spec =
        SandboxSessionSpec.builder()
            .ownerId("owner")
            .credentialVersion("version")
            .operationId("operation")
            .deadline(Instant.now().plusSeconds(60))
            .mayCreate(true)
            .build();
    SandboxExecutionTemplate program =
        SandboxExecutionTemplate.builder()
            .id("copy-data")
            .command("cat /tmp/input.json > /tmp/output.json")
            .inputFile("/tmp/input.json")
            .outputFile("/tmp/output.json")
            .maximumBytes(6 * 1024 * 1024)
            .commandTimeoutSeconds(10)
            .build();
    E2bExecutionSession session =
        new E2bExecutionSession(
            sdk, null, http, mock(E2bControlClient.class), "test-control-key", spec);
    try {
      byte[] received =
          org.junit.jupiter.api.Assertions.assertDoesNotThrow(
              () -> session.execute(program, input));
      assertThat(received).isEqualTo(output);
      verify(sdk).exec(isNull(), eq(program.command()), eq(10));
      assertThat(calls).hasSize(2);
    } finally {
      session.close(() -> {});
    }
  }
}
