package com.donts.backend.agent.infrastructure.content.render;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.RenderOutcome;
import com.donts.backend.agent.application.content.artifact.dto.ValidatedSource;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import com.donts.backend.common.json.JsonUtils;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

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
}
