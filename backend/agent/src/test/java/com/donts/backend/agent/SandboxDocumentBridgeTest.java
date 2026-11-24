package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.ModelToolCalls;
import com.donts.backend.agent.application.content.artifact.ArtifactReferences;
import com.donts.backend.agent.application.content.artifact.BlockSources;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.ModelArtifactReferences;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.*;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.CorrectionProgress;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.content.render.RenderStage;
import com.donts.backend.agent.infrastructure.content.source.NativeArtifactSources;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals;
import com.donts.backend.agent.infrastructure.engine.contentedit.BlockSourceTool;
import com.donts.backend.agent.infrastructure.engine.contentedit.CandidateTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentReadTools;
import com.donts.backend.agent.infrastructure.sandbox.ManagedSandbox;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class SandboxDocumentBridgeTest {
  static final RunLease LEASE =
      RunLease.builder()
          .ownerId("00000000-0000-4000-8000-000000000001")
          .conversationId("00000000-0000-4000-8000-000000000002")
          .taskId("00000000-0000-4000-8000-000000000003")
          .runId("00000000-0000-4000-8000-000000000004")
          .goalRevision(1L)
          .fencing(1L)
          .build();

  @Test
  void imageArtifactValidatesBytesUploadsPrivateAssetAndProducesNativeAssetImageNode()
      throws Exception {
    var store = mock(DocumentArtifactStore.class);
    var tasks = mock(TaskFence.class);
    var upload = mock(AssetUploadApi.class);
    var renderer = mock(ArtifactRenderer.class);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(store.call(any(), any())).thenReturn(Optional.empty());
    when(upload.uploadOnce(any(), any(), any(), any(), any()))
        .thenAnswer(
            inv -> {
              byte[] bytes = inv.getArgument(4);
              return new AssetApi.AssetView(
                  "11111111-1111-4111-8111-111111111111",
                  inv.getArgument(2),
                  inv.getArgument(3),
                  (long) bytes.length,
                  "sha-png",
                  null);
            });

    var artifacts =
        new DocumentArtifacts(
            store,
            tasks,
            new NativeArtifactSources(),
            renderer,
            ArtifactFixtures.uploads(upload),
            mock(DocumentCandidateStore.class));

    byte[] png = samplePng();
    var validCmd =
        ArtifactCommand.builder()
            .kind(ArtifactKind.IMAGE)
            .title("销售趋势图")
            .alt("2026 Q1 趋势")
            .fileName("trend.png")
            .imageBytes(png)
            .build();
    DocumentArtifact ready = artifacts.prepare(LEASE, "call-img-1", validCmd);
    assertThat(ready.state()).isEqualTo(ArtifactState.READY);
    assertThat(ready.sourceAssetId()).isEqualTo("11111111-1111-4111-8111-111111111111");
    assertThat(ready.node()).containsEntry("type", "assetImage");
    @SuppressWarnings("unchecked")
    Map<String, Object> attrs = (Map<String, Object>) ready.node().get("attrs");
    assertThat(attrs)
        .containsEntry("assetId", "11111111-1111-4111-8111-111111111111")
        .containsEntry("mimeType", "image/png")
        .containsEntry("alt", "2026 Q1 趋势");
    verifyNoInteractions(renderer);

    // Corrupt bytes must fail validation before upload
    var invalidCmd =
        ArtifactCommand.builder()
            .kind(ArtifactKind.IMAGE)
            .fileName("bad.png")
            .imageBytes("not-a-png".getBytes(StandardCharsets.UTF_8))
            .build();
    DocumentArtifact invalid = artifacts.prepare(LEASE, "call-img-bad", invalidCmd);
    assertThat(invalid.state()).isEqualTo(ArtifactState.INVALID);
    verify(upload, times(1)).uploadOnce(any(), any(), any(), any(), any());
  }

  @Test
  void htmlArtifactViaSandboxPathRendersPlaywrightScreenshotWhenSupported() throws Exception {
    var store = mock(DocumentArtifactStore.class);
    var tasks = mock(TaskFence.class);
    var upload = mock(AssetUploadApi.class);
    var renderer = mock(ArtifactRenderer.class);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(store.call(any(), any())).thenReturn(Optional.empty());
    when(renderer.supportsHtmlRender(LEASE)).thenReturn(true);
    byte[] previewPng = samplePng();
    when(renderer.render(eq(LEASE), eq(ArtifactKind.HTML), any()))
        .thenReturn(List.of(new RenderedPage("HTML", previewPng, 4, 4)));
    when(upload.uploadOnce(any(), any(), any(), any(), any()))
        .thenAnswer(
            inv -> {
              byte[] bytes = inv.getArgument(4);
              String mime = inv.getArgument(3);
              return new AssetApi.AssetView(
                  "image/png".equals(mime) ? "preview-asset-1" : "html-asset-1",
                  inv.getArgument(2),
                  mime,
                  (long) bytes.length,
                  "sha",
                  null);
            });

    var artifacts =
        new DocumentArtifacts(
            store,
            tasks,
            new NativeArtifactSources(),
            renderer,
            ArtifactFixtures.uploads(upload),
            mock(DocumentCandidateStore.class));
    var refs = mock(ModelReferences.class);
    ModelReference htmlRef =
        ModelReference.builder()
            .ref("art-html-1")
            .kind("artifact")
            .ownerId(LEASE.ownerId())
            .taskId(LEASE.taskId())
            .goalRevision(LEASE.goalRevision())
            .objectId("art-obj-1")
            .version(1)
            .digest("digest-1")
            .build();
    when(refs.issue(any(), anyString(), anyString(), anyInt(), any())).thenReturn(htmlRef);
    var visuals = mock(ArtifactVisuals.class);
    when(visuals.images(eq(LEASE), any(), anyInt()))
        .thenReturn(
            List.of(
                ImageBlock.builder()
                    .source(
                        io.agentscope.core.message.Base64Source.builder()
                            .mediaType("image/png")
                            .data(Base64.getEncoder().encodeToString(previewPng))
                            .build())
                    .build()));
    var sandbox = mock(ManagedSandbox.class);
    when(sandbox.downloadFile("outputs/dashboard.html"))
        .thenReturn("<!doctype html><html><body><h1>Dashboard</h1></body></html>".getBytes());

    var blockSourceTool = mock(BlockSourceTool.class);
    var stubBlockTool =
        new io.agentscope.core.tool.SchemaOnlyTool(
            "read_block_source", "stub", Map.of("type", "object"));
    when(blockSourceTool.tool(any(), any())).thenReturn(stubBlockTool);
    var tools =
        new ArtifactTools(
            blockSourceTool,
            artifacts,
            mock(BlockSources.class),
            mock(MaterialContentReader.class),
            tasks,
            mock(TaskMaterialStore.class),
            Schedulers.immediate(),
            visuals,
            refs,
            mock(CorrectionProgress.class),
            mock(ModelToolCalls.class));
    Toolkit toolkit =
        tools.toolkit(LEASE, () -> true, Set.of("html", "image", "mermaid", "drawio"), sandbox);
    var call =
        ToolCallParam.builder()
            .toolUseBlock(
                ToolUseBlock.builder()
                    .id("call-html-1")
                    .name("prepare_document_artifact")
                    .input(
                        Map.of(
                            "kind",
                            "html",
                            "title",
                            "交互看板",
                            "sandboxPath",
                            "outputs/dashboard.html"))
                    .build())
            .build();
    ToolResultBlock result = toolkit.callTool(call).block();
    assertThat(result).isNotNull();
    assertThat(result.getOutput()).anyMatch(ImageBlock.class::isInstance);
    verify(renderer, times(1)).render(eq(LEASE), eq(ArtifactKind.HTML), any());
  }

  @Test
  void candidateToolsCreateAndEditAcceptMarkdownFromSandboxAndSpliceArtifactEmbeds()
      throws Exception {
    var candidates = mock(DocumentCandidates.class);
    var refs = mock(ModelReferences.class);
    var artifactRefs = mock(ModelArtifactReferences.class);
    var calls = mock(ModelToolCalls.class);
    var progress = mock(CorrectionProgress.class);
    var fence = mock(TaskFence.class);
    var readTools = mock(DocumentReadTools.class);
    when(readTools.toolkit(any(), any())).thenReturn(new Toolkit());
    when(fence.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(artifactRefs.resolve(eq(LEASE), any())).thenAnswer(c -> c.getArgument(1));
    ModelReference candRef =
        ModelReference.builder()
            .ref("cand-1")
            .kind("candidate")
            .ownerId(LEASE.ownerId())
            .taskId(LEASE.taskId())
            .goalRevision(LEASE.goalRevision())
            .objectId("cand-db-1")
            .version(1)
            .digest("digest-cand")
            .build();
    when(refs.issue(any(), anyString(), anyString(), anyInt(), any())).thenReturn(candRef);
    when(candidates.parseMarkdownNodes(anyString()))
        .thenAnswer(
            inv -> {
              String md = inv.getArgument(0);
              return List.of(
                  Map.of(
                      "type",
                      "paragraph",
                      "content",
                      List.of(Map.of("type", "text", "text", md.strip()))));
            });

    var capturedCommand = new AtomicReference<CandidateCommand>();
    when(candidates.prepare(eq(LEASE), anyString(), any()))
        .thenAnswer(
            inv -> {
              CandidateCommand cmd = inv.getArgument(2);
              capturedCommand.set(cmd);
              return CandidateView.builder()
                  .status("ready")
                  .candidateId("cand-db-1")
                  .candidateVersion(1)
                  .baseRevision(cmd.baseRevision() == null ? 0L : cmd.baseRevision())
                  .issues(List.of())
                  .warnings(List.of())
                  .build();
            });

    var sandbox = mock(ManagedSandbox.class);
    when(sandbox.downloadFile("outputs/report.md"))
        .thenReturn(
            "# 季度总结\n\n![趋势图](dontskb-artifact:art-img-1)\n\n尾段说明"
                .getBytes(StandardCharsets.UTF_8));
    when(sandbox.downloadFile("outputs/section.md"))
        .thenReturn("新增段落\n\n![看板](dontskb-artifact:art-html-1)".getBytes(StandardCharsets.UTF_8));

    var candidateTools =
        new CandidateTools(
            readTools,
            candidates,
            refs,
            fence,
            Schedulers.immediate(),
            artifactRefs,
            progress,
            calls);
    Toolkit toolkit = candidateTools.toolkit(LEASE, () -> true, sandbox);

    // 1. prepare_document_create with markdownSandboxPath
    var createCall =
        ToolCallParam.builder()
            .toolUseBlock(
                ToolUseBlock.builder()
                    .id("call-create-md")
                    .name("prepare_document_create")
                    .input(
                        Map.of(
                            "title",
                            "Q1 分析报告",
                            "format",
                            "markdown",
                            "markdownSandboxPath",
                            "outputs/report.md"))
                    .build())
            .build();
    toolkit.callTool(createCall).block();
    assertThat(capturedCommand.get()).isNotNull();
    assertThat(capturedCommand.get().mode()).isEqualTo(CandidateMode.CREATE);
    assertThat(capturedCommand.get().format()).isEqualTo("native");
    @SuppressWarnings("unchecked")
    Map<String, Object> bodyMap = (Map<String, Object>) capturedCommand.get().body();
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> createBlocks = (List<Map<String, Object>>) bodyMap.get("content");
    assertThat(createBlocks)
        .anySatisfy(
            node -> {
              assertThat(node).containsEntry("type", "artifact");
              assertThat(node).containsEntry("artifactRef", "art-img-1");
              @SuppressWarnings("unchecked")
              Map<String, Object> attrs = (Map<String, Object>) node.get("attrs");
              assertThat(attrs).containsEntry("alt", "趋势图");
            });

    // 2. prepare_document_edit with insert_markdown_from_sandbox
    var editCall =
        ToolCallParam.builder()
            .toolUseBlock(
                ToolUseBlock.builder()
                    .id("call-edit-md")
                    .name("prepare_document_edit")
                    .input(
                        Map.of(
                            "documentId",
                            "doc-1",
                            "baseRevision",
                            5,
                            "operations",
                            List.of(
                                Map.of(
                                    "type",
                                    "insert_markdown_from_sandbox",
                                    "beforeBlockId",
                                    "blk-1",
                                    "markdownSandboxPath",
                                    "outputs/section.md"))))
                    .build())
            .build();
    toolkit.callTool(editCall).block();
    assertThat(capturedCommand.get().mode()).isEqualTo(CandidateMode.EDIT);
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> ops = (List<Map<String, Object>>) capturedCommand.get().operations();
    assertThat(ops).hasSize(1);
    assertThat(ops.getFirst())
        .containsEntry("type", "insert_blocks")
        .containsEntry("beforeBlockId", "blk-1");
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> insertedBlocks =
        (List<Map<String, Object>>) ops.getFirst().get("nodes");
    assertThat(insertedBlocks).hasSize(2);
    assertThat(insertedBlocks.get(1))
        .containsEntry("type", "artifact")
        .containsEntry("artifactRef", "art-html-1");
  }

  @Test
  @SuppressWarnings("unchecked")
  void artifactReferencesAndTiptapNodesValidateMarkdownAltAcrossAllFourKindsAndRejectBadAttrs() {
    assertThat(RenderStage.findByCode("html_render")).contains(RenderStage.HTML_RENDER);

    String assetImg = "11111111-1111-4111-8111-111111111111";
    String assetHtml = "22222222-2222-4222-8222-222222222222";
    String assetDrawSrc = "33333333-3333-4333-8333-333333333333";
    String assetDrawPrev = "44444444-4444-4444-8444-444444444444";

    DocumentArtifact imgArt =
        DocumentArtifact.builder()
            .id("art-img")
            .kind(ArtifactKind.IMAGE)
            .state(ArtifactState.READY)
            .node(
                Map.of(
                    "type",
                    "assetImage",
                    "attrs",
                    Map.of(
                        "assetId",
                        assetImg,
                        "filename",
                        "chart.png",
                        "mimeType",
                        "image/png",
                        "size",
                        120L,
                        "alt",
                        "原图")))
            .build();
    Map<String, Object> htmlAttrs = new LinkedHashMap<>();
    htmlAttrs.put("assetId", assetHtml);
    htmlAttrs.put("filename", "board.html");
    htmlAttrs.put("mimeType", "text/html");
    htmlAttrs.put("size", 256L);
    htmlAttrs.put("title", "默认标题");
    htmlAttrs.put("height", 480);
    htmlAttrs.put("caption", null);
    htmlAttrs.put("externalResources", false);
    DocumentArtifact htmlArt =
        DocumentArtifact.builder()
            .id("art-html")
            .kind(ArtifactKind.HTML)
            .state(ArtifactState.READY)
            .node(Map.of("type", "htmlEmbed", "attrs", htmlAttrs))
            .build();
    DocumentArtifact drawioArt =
        DocumentArtifact.builder()
            .id("art-drawio")
            .kind(ArtifactKind.DRAWIO)
            .state(ArtifactState.READY)
            .node(
                Map.of(
                    "type",
                    "diagram",
                    "attrs",
                    Map.of(
                        "sourceAssetId",
                        assetDrawSrc,
                        "previewAssetId",
                        assetDrawPrev,
                        "title",
                        "架构图")))
            .build();
    DocumentArtifact mermaidArt =
        DocumentArtifact.builder()
            .id("art-mermaid")
            .kind(ArtifactKind.MERMAID)
            .state(ArtifactState.READY)
            .node(
                Map.of(
                    "type",
                    "codeBlock",
                    "attrs",
                    Map.of("language", "mermaid"),
                    "content",
                    List.of(Map.of("type", "text", "text", "graph TD; A-->B;"))))
            .build();

    List<DocumentArtifact> ready = List.of(imgArt, htmlArt, drawioArt, mermaidArt);
    List<Map<String, Object>> placeholders =
        List.of(
            Map.of(
                "type",
                "artifact",
                "artifactId",
                "art-img",
                "attrs",
                Map.of("blockId", "blk-1", "alt", "销售趋势")),
            Map.of(
                "type",
                "artifact",
                "artifactId",
                "art-html",
                "attrs",
                Map.of("blockId", "blk-2", "alt", "交互看板")),
            Map.of(
                "type",
                "artifact",
                "artifactId",
                "art-drawio",
                "attrs",
                Map.of("blockId", "blk-3", "alt", "系统架构")),
            Map.of(
                "type",
                "artifact",
                "artifactId",
                "art-mermaid",
                "attrs",
                Map.of("blockId", "blk-4", "alt", "流程图")));

    List<Map<String, Object>> resolved =
        (List<Map<String, Object>>) ArtifactReferences.resolve(placeholders, ready);
    assertThat((Map<String, Object>) resolved.get(0).get("attrs")).containsEntry("alt", "销售趋势");
    assertThat((Map<String, Object>) resolved.get(1).get("attrs"))
        .containsEntry("title", "交互看板")
        .doesNotContainKey("alt");
    assertThat((Map<String, Object>) resolved.get(2).get("attrs"))
        .containsEntry("title", "系统架构")
        .doesNotContainKey("alt");
    assertThat((Map<String, Object>) resolved.get(3).get("attrs"))
        .containsEntry("language", "mermaid")
        .doesNotContainKey("alt")
        .doesNotContainKey("title");

    // All 4 resolved nodes must pass real TiptapNodes + DocumentContent schema validation!
    List<com.donts.backend.knowledge.domain.content.editor.model.EditorNode> editorChildren =
        resolved.stream()
            .map(
                n -> {
                  List<com.donts.backend.knowledge.domain.content.editor.model.EditorNode> kids =
                      null;
                  if (n.get("content") instanceof List<?> rawKids) {
                    kids =
                        rawKids.stream()
                            .map(
                                k -> {
                                  Map<String, Object> km = (Map<String, Object>) k;
                                  return TiptapNodes.node(
                                      (String) km.get("type"),
                                      null,
                                      (String) km.get("text"),
                                      null,
                                      null);
                                })
                            .toList();
                  }
                  return TiptapNodes.node(
                      (String) n.get("type"),
                      (Map<String, Object>) n.get("attrs"),
                      null,
                      kids,
                      null);
                })
            .toList();
    var doc = TiptapNodes.node("doc", null, null, editorChildren, null);
    assertThatCode(() -> new DocumentContent(4, doc)).doesNotThrowAnyException();

    // Disallowed attributes per kind must still be rejected
    assertThatThrownBy(
            () ->
                ArtifactReferences.resolve(
                    Map.of(
                        "type",
                        "artifact",
                        "artifactId",
                        "art-mermaid",
                        "attrs",
                        Map.of("title", "非法")),
                    ready))
        .isInstanceOf(ArtifactSourceException.class);
    assertThatThrownBy(
            () ->
                ArtifactReferences.resolve(
                    Map.of(
                        "type",
                        "artifact",
                        "artifactId",
                        "art-drawio",
                        "attrs",
                        Map.of("height", 300)),
                    ready))
        .isInstanceOf(ArtifactSourceException.class);
    assertThatThrownBy(
            () ->
                ArtifactReferences.resolve(
                    Map.of(
                        "type",
                        "artifact",
                        "artifactId",
                        "art-html",
                        "attrs",
                        Map.of("externalResources", true)),
                    ready))
        .isInstanceOf(ArtifactSourceException.class);
  }

  private static byte[] samplePng() throws Exception {
    BufferedImage image = new BufferedImage(4, 4, BufferedImage.TYPE_INT_RGB);
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    ImageIO.write(image, "png", out);
    return out.toByteArray();
  }
}
