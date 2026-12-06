package com.donts.backend.agent.infrastructure.content.render;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.content.artifact.dto.RenderOutcome;
import com.donts.backend.agent.application.content.artifact.dto.ValidatedSource;
import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bControlClient;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxSessionSpec;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.extensions.sandbox.e2b.E2bSandboxState;
import io.agentscope.harness.agent.sandbox.ExecResult;
import io.agentscope.harness.agent.sandbox.Sandbox;
import io.agentscope.harness.agent.sandbox.SandboxException;
import io.agentscope.harness.agent.sandbox.SandboxFileTransfer;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CancellationException;
import javax.imageio.ImageIO;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

class E2bArtifactRendererReuseTest {
  @Test
  void reusesActiveE2bRunSessionWithoutCreatingEphemeralSandbox() throws Exception {
    BufferedImage image = new BufferedImage(800, 400, BufferedImage.TYPE_INT_RGB);
    Graphics2D g = image.createGraphics();
    try {
      g.setColor(Color.WHITE);
      g.fillRect(0, 0, 800, 400);
      g.setColor(Color.DARK_GRAY);
      g.fillRect(40, 40, 720, 320);
    } finally {
      g.dispose();
    }
    ByteArrayOutputStream png = new ByteArrayOutputStream();
    assertThat(ImageIO.write(image, "png", png)).isTrue();
    String pngBase64 = Base64.getEncoder().encodeToString(png.toByteArray());

    Map<String, Object> remotePayload =
        Map.of(
            "pages",
            List.of(Map.of("name", "HTML", "png", pngBase64, "width", 800, "height", 400)),
            "externalBlocked",
            true,
            "errors",
            List.of(
                Map.of("source", "console.error", "message", "Chart font fallback"),
                Map.of("source", "pageerror", "message", "ResizeObserver warning")));
    byte[] rawOutput = JsonUtils.toJson(remotePayload).getBytes(StandardCharsets.UTF_8);

    E2bRuntime runtime = mock(E2bRuntime.class);
    E2bRunSession activeSession = mock(E2bRunSession.class);
    when(activeSession.isHealthy()).thenReturn(true);
    when(activeSession.runProgram(any(), any())).thenReturn(rawOutput);

    E2bArtifactRenderer renderer = new E2bArtifactRenderer(runtime);
    RunLease lease = RunLease.builder().ownerId("owner-1").taskId("task-1").runId("run-1").build();
    ValidatedSource source =
        new ValidatedSource("<html><body><h1>Demo</h1></body></html>", List.of(), List.of());

    RenderOutcome outcome = renderer.render(lease, ArtifactKind.HTML, source, activeSession);

    assertThat(outcome.pages()).hasSize(1);
    assertThat(outcome.pages().getFirst().name()).isEqualTo("HTML");
    assertThat(outcome.pages().getFirst().width()).isEqualTo(800);
    assertThat(outcome.pages().getFirst().height()).isEqualTo(400);
    assertThat(outcome.externalBlocked()).isTrue();
    assertThat(outcome.errors())
        .containsExactly("console.error: Chart font fallback", "pageerror: ResizeObserver warning");
    verify(activeSession).runProgram(any(), any());
    verify(runtime, never()).prepare(any());
  }

  @Test
  void warmTransientFailureFallsBackOnceToEphemeralAndLogsSafeDiagnostics() throws Exception {
    byte[] rawOutput = validHtmlRenderOutput();
    E2bRuntime runtime = mock(E2bRuntime.class);
    when(runtime.credentialVersion(any(), any())).thenReturn("version");
    E2bExecutionSession ephemeral = mock(E2bExecutionSession.class);
    when(ephemeral.execute(any(), any())).thenReturn(rawOutput);
    when(runtime.prepare(any())).thenReturn(ephemeral);

    E2bRunSession activeSession = mock(E2bRunSession.class);
    when(activeSession.isHealthy()).thenReturn(true);
    when(activeSession.runProgram(any(), any()))
        .thenThrow(
            new SandboxFailure(
                SandboxFailureCode.SANDBOX_PROGRAM_FAILED,
                new SandboxException.ExecException(
                    1,
                    "",
                    "Error: Cannot find module 'playwright' Authorization: Bearer warm-secret-tok")));

    E2bArtifactRenderer renderer = new E2bArtifactRenderer(runtime);
    RunLease lease = RunLease.builder().ownerId("owner-1").taskId("task-1").runId("run-1").build();
    ValidatedSource source =
        new ValidatedSource(
            "<html><body><h1>PrivateTitleXYZ</h1></body></html>", List.of(), List.of());

    Logger logger = (Logger) LoggerFactory.getLogger(E2bArtifactRenderer.class);
    ListAppender<ILoggingEvent> logs = new ListAppender<>();
    logs.start();
    logger.addAppender(logs);
    RenderOutcome outcome;
    try {
      outcome = renderer.render(lease, ArtifactKind.HTML, source, activeSession);
    } finally {
      logger.detachAppender(logs);
      logs.stop();
    }

    assertThat(outcome.pages()).hasSize(1);
    verify(activeSession, times(1)).runProgram(any(), any());
    verify(runtime, times(1)).prepare(any());
    verify(ephemeral, times(1)).start();
    verify(ephemeral, times(1)).execute(any(), any());
    verify(ephemeral, times(1)).close();
    assertThat(logs.list)
        .singleElement()
        .satisfies(
            event ->
                assertThat(event.getFormattedMessage())
                    .contains("kind=html")
                    .contains("mode=warm")
                    .contains("reason=fallback_to_ephemeral")
                    .contains("exitCode=1")
                    .contains("Cannot find module 'playwright'")
                    .contains("[redacted]")
                    .doesNotContain("warm-secret-tok")
                    .doesNotContain("PrivateTitleXYZ"));
  }

  @Test
  void warmSyntaxOrContentSourceErrorDoesNotFallBackToEphemeral() throws Exception {
    E2bRuntime runtime = mock(E2bRuntime.class);
    E2bRunSession activeSession = mock(E2bRunSession.class);
    when(activeSession.isHealthy()).thenReturn(true);
    when(activeSession.runProgram(any(), any()))
        .thenReturn(
            "{\"error\":\"MERMAID_PARSE_FAILED\",\"line\":4,\"column\":2}"
                .getBytes(StandardCharsets.UTF_8));

    E2bArtifactRenderer renderer = new E2bArtifactRenderer(runtime);
    RunLease lease = RunLease.builder().ownerId("owner-1").taskId("task-1").runId("run-1").build();
    ValidatedSource source = new ValidatedSource("graph TD; A[bad", List.of(), List.of());

    assertThatThrownBy(() -> renderer.render(lease, ArtifactKind.MERMAID, source, activeSession))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            failure -> {
              assertThat(failure.getIssue().code()).isEqualTo("MERMAID_PARSE_FAILED");
              assertThat(failure.getIssue().actual()).isEqualTo(Map.of("line", 4, "column", 2));
            });

    verify(activeSession, times(1)).runProgram(any(), any());
    verify(runtime, never()).prepare(any());
  }

  @Test
  void warmCancellationDoesNotFallBackToEphemeral() throws Exception {
    E2bRuntime runtime = mock(E2bRuntime.class);
    E2bRunSession activeSession = mock(E2bRunSession.class);
    when(activeSession.isHealthy()).thenReturn(true);
    when(activeSession.runProgram(any(), any())).thenThrow(new InterruptedException("cancelled"));

    E2bArtifactRenderer renderer = new E2bArtifactRenderer(runtime);
    RunLease lease = RunLease.builder().ownerId("owner-1").taskId("task-1").runId("run-1").build();
    ValidatedSource source = new ValidatedSource("graph TD; A-->B", List.of(), List.of());

    try {
      assertThatThrownBy(() -> renderer.render(lease, ArtifactKind.MERMAID, source, activeSession))
          .isInstanceOf(CancellationException.class);
      assertThat(Thread.currentThread().isInterrupted()).isTrue();
    } finally {
      Thread.interrupted();
    }

    verify(runtime, never()).prepare(any());
  }

  @Test
  void warmProgramFailureDoesNotPoisonFencedSandboxAndCleansTempFilesBeforeFallback()
      throws Exception {
    RunLease lease = RunLease.builder().ownerId("owner-1").taskId("task-1").runId("run-1").build();
    SandboxRun run =
        SandboxRun.builder()
            .id("sandbox-run-1")
            .ownerId("owner-1")
            .credentialVersion("version")
            .templateId("tpl-1")
            .deadline(Instant.now().plusSeconds(600))
            .build();
    Sandbox warmSdk = mock(Sandbox.class);
    E2bSandboxState state = new E2bSandboxState();
    state.setSandboxId("warm-sbx");
    state.setSandboxDomain("e2b.app");
    state.setEnvdAccessToken("test-envd-token");
    when(warmSdk.getState()).thenReturn(state);
    when(warmSdk.exec(isNull(), anyString(), anyInt()))
        .thenAnswer(
            call -> {
              String cmd = call.getArgument(1, String.class);
              if (cmd.startsWith("rm -f ")) {
                return new ExecResult(0, "", "", false);
              }
              return new ExecResult(1, "", "Error: Cannot find module 'playwright'", false);
            });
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
    try {
      SandboxSessionSpec spec =
          SandboxSessionSpec.builder()
              .ownerId("owner-1")
              .credentialVersion("version")
              .operationId("op-1")
              .deadline(Instant.now().plusSeconds(600))
              .mayCreate(false)
              .build();
      E2bExecutionSession warmExecution =
          new E2bExecutionSession(
              warmSdk, null, http, mock(E2bControlClient.class), "test-api-key", spec);
      SandboxRuns runs = mock(SandboxRuns.class);
      FencedSandbox fenced =
          new FencedSandbox(warmSdk, lease, run, runs, mock(SandboxFileTransfer.class));
      E2bRunSession warmSession = new E2bRunSession(fenced, run, runs, warmExecution);

      E2bRuntime runtime = mock(E2bRuntime.class);
      when(runtime.credentialVersion(any(), any())).thenReturn("version");
      E2bExecutionSession ephemeral = mock(E2bExecutionSession.class);
      when(ephemeral.execute(any(), any())).thenReturn(validHtmlRenderOutput());
      when(runtime.prepare(any())).thenReturn(ephemeral);

      E2bArtifactRenderer renderer = new E2bArtifactRenderer(runtime);
      ValidatedSource source =
          new ValidatedSource("<html><body><h1>Demo</h1></body></html>", List.of(), List.of());

      RenderOutcome outcome = renderer.render(lease, ArtifactKind.HTML, source, warmSession);

      assertThat(outcome.pages()).hasSize(1);
      assertThat(fenced.hasFatalFailure()).isFalse();
      assertThat(warmSession.isHealthy()).isTrue();
      verify(warmSdk)
          .exec(
              isNull(),
              argThat(cmd -> cmd != null && cmd.startsWith("rm -f /tmp/dontskb-render-")),
              anyInt());
      verify(runtime, times(1)).prepare(any());
      verify(ephemeral, times(1)).close();
    } finally {
      http.dispatcher().executorService().shutdown();
      http.connectionPool().evictAll();
    }
  }

  private static byte[] validHtmlRenderOutput() throws Exception {
    BufferedImage image = new BufferedImage(100, 50, BufferedImage.TYPE_INT_RGB);
    ByteArrayOutputStream png = new ByteArrayOutputStream();
    assertThat(ImageIO.write(image, "png", png)).isTrue();
    String pngBase64 = Base64.getEncoder().encodeToString(png.toByteArray());
    Map<String, Object> remotePayload =
        Map.of(
            "pages",
            List.of(Map.of("name", "HTML", "png", pngBase64, "width", 100, "height", 50)),
            "externalBlocked",
            false,
            "errors",
            List.of());
    return JsonUtils.toJson(remotePayload).getBytes(StandardCharsets.UTF_8);
  }
}
