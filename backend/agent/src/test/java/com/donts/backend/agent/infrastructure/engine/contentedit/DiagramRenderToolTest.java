package com.donts.backend.agent.infrastructure.engine.contentedit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.RenderOutcome;
import com.donts.backend.agent.application.content.artifact.dto.RenderedPage;
import com.donts.backend.agent.application.content.artifact.port.ArtifactRenderer;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.content.source.NativeArtifactSources;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.scheduler.Schedulers;

class DiagramRenderToolTest {
  private static final RunLease LEASE =
      RunLease.builder()
          .ownerId("owner-1")
          .conversationId("conv-1")
          .taskId("task-1")
          .runId("run-1")
          .goalRevision(1)
          .fencing(1)
          .build();

  @Test
  void rendersMermaidDrawioAndHtmlWithPermanentAssetsAndDownscaledPreviews() throws Exception {
    ArtifactRenderer renderer = mock(ArtifactRenderer.class);
    AssetUploadApi uploads = mock(AssetUploadApi.class);
    TaskFence fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(inv -> ((Supplier<?>) inv.getArgument(1)).get());

    byte[] largePng = largeSamplePng(2200, 1400);
    when(renderer.renderOutcome(eq(LEASE), eq(ArtifactKind.MERMAID), any(), any()))
        .thenReturn(
            new RenderOutcome(
                List.of(new RenderedPage("mermaid", largePng, 2200, 1400)), false, List.of()));
    when(renderer.renderOutcome(eq(LEASE), eq(ArtifactKind.DRAWIO), any(), any()))
        .thenReturn(
            new RenderOutcome(
                List.of(new RenderedPage("Page-1", largePng, 2200, 1400)), false, List.of()));
    when(renderer.renderOutcome(eq(LEASE), eq(ArtifactKind.HTML), any(), any()))
        .thenReturn(
            new RenderOutcome(
                List.of(new RenderedPage("HTML", largePng, 2200, 1400)),
                true,
                List.of("console.error: blocked external font")));

    when(uploads.uploadOnce(eq("owner-1"), anyString(), anyString(), anyString(), any()))
        .thenAnswer(
            inv ->
                AssetApi.AssetView.builder()
                    .id(UUID.randomUUID().toString())
                    .fileName(inv.getArgument(2))
                    .contentType(inv.getArgument(3))
                    .size(((byte[]) inv.getArgument(4)).length)
                    .sha256("a".repeat(64))
                    .build());

    @SuppressWarnings("unchecked")
    ObjectProvider<AssetUploadApi> uploadProvider = mock(ObjectProvider.class);
    when(uploadProvider.getIfAvailable()).thenReturn(uploads);

    DiagramRenderTool factory =
        new DiagramRenderTool(
            new NativeArtifactSources(), renderer, uploadProvider, fence, Schedulers.immediate());
    Toolkit toolkit = factory.toolkit(LEASE, () -> true, null, () -> true);
    var tool = toolkit.getTool(AgentToolNames.RENDER_DIAGRAM);
    assertThat(tool).isNotNull();

    // 1. Mermaid: renders downscaled preview, does NOT upload permanent assets
    ToolResultBlock mermaidResult =
        tool.callAsync(
                callParam("call-m", Map.of("kind", "mermaid", "source", "graph TD\n  A --> B")))
            .block();
    assertThat(mermaidResult).isNotNull();
    assertThat(mermaidResult.getState()).isEqualTo(ToolResultState.SUCCESS);
    verify(uploads, never()).uploadOnce(any(), any(), any(), any(), any());
    assertDownscaledImageBlock(mermaidResult);

    // 2. DrawIO: uploads 2 permanent assets (source + preview) and returns downscaled preview
    String drawioXml =
        "<mxfile><diagram id=\"p1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"Service\" style=\"rounded=1;\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"20\" y=\"20\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>";
    ToolResultBlock drawioResult =
        tool.callAsync(
                callParam("call-d", Map.of("kind", "drawio", "source", drawioXml, "title", "系统架构")))
            .block();
    assertThat(drawioResult).isNotNull();
    assertThat(drawioResult.getState()).isEqualTo(ToolResultState.SUCCESS);
    Map<?, ?> drawioJson =
        JsonUtils.fromJson(((TextBlock) drawioResult.getOutput().getFirst()).getText(), Map.class);
    assertThat(drawioJson.get("sourceAssetId")).isNotNull();
    assertThat(drawioJson.get("previewAssetId")).isNotNull();
    assertThat(String.valueOf(drawioJson.get("embedSyntax"))).contains("dontskb-diagram:");
    verify(uploads, times(2))
        .uploadOnce(eq("owner-1"), anyString(), anyString(), anyString(), any());
    assertDownscaledImageBlock(drawioResult);

    // 3. HTML: uploads text/html asset and forwards externalBlocked & errors
    String htmlSource = "<!DOCTYPE html><html><body><h1>Chart</h1></body></html>";
    ToolResultBlock htmlResult =
        tool.callAsync(
                callParam(
                    "call-h",
                    Map.of(
                        "kind",
                        "html",
                        "source",
                        htmlSource,
                        "title",
                        "交互原型",
                        "externalResources",
                        false)))
            .block();
    assertThat(htmlResult).isNotNull();
    assertThat(htmlResult.getState()).isEqualTo(ToolResultState.SUCCESS);
    Map<?, ?> htmlJson =
        JsonUtils.fromJson(((TextBlock) htmlResult.getOutput().getFirst()).getText(), Map.class);
    assertThat(htmlJson.get("assetId")).isNotNull();
    assertThat(htmlJson.get("externalBlocked")).isEqualTo(true);
    assertThat((List<?>) htmlJson.get("errors")).hasSize(1);
    assertThat(String.valueOf(htmlJson.get("embedSyntax"))).contains("dontskb-html:");
    verify(uploads, times(3))
        .uploadOnce(eq("owner-1"), anyString(), anyString(), anyString(), any());
    assertDownscaledImageBlock(htmlResult);
  }

  private static void assertDownscaledImageBlock(ToolResultBlock result) throws Exception {
    ImageBlock image =
        result.getOutput().stream()
            .filter(ImageBlock.class::isInstance)
            .map(ImageBlock.class::cast)
            .findFirst()
            .orElseThrow();
    Base64Source source = (Base64Source) image.getSource();
    byte[] decoded = Base64.getDecoder().decode(source.getData());
    assertThat(decoded.length).isLessThanOrEqualTo(150 * 1024);
    BufferedImage parsed = ImageIO.read(new ByteArrayInputStream(decoded));
    assertThat(Math.max(parsed.getWidth(), parsed.getHeight())).isLessThanOrEqualTo(1280);
  }

  private static byte[] largeSamplePng(int width, int height) throws Exception {
    BufferedImage img = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
    Graphics2D g = img.createGraphics();
    g.setColor(Color.WHITE);
    g.fillRect(0, 0, width, height);
    g.setColor(new Color(37, 99, 235));
    g.fillRect(100, 100, width - 200, height - 200);
    g.dispose();
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    ImageIO.write(img, "png", out);
    return out.toByteArray();
  }

  private static ToolCallParam callParam(String callId, Map<String, Object> input) {
    ToolUseBlock use =
        ToolUseBlock.builder().id(callId).name(AgentToolNames.RENDER_DIAGRAM).input(input).build();
    return ToolCallParam.builder().toolUseBlock(use).input(input).build();
  }
}
