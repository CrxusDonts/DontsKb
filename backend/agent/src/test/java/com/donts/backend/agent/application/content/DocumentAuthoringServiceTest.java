package com.donts.backend.agent.application.content;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactIssueCode;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.content.artifact.dto.RenderOutcome;
import com.donts.backend.agent.application.content.artifact.dto.RenderedPage;
import com.donts.backend.agent.application.content.artifact.port.ArtifactRenderer;
import com.donts.backend.agent.application.content.artifact.port.ArtifactSources;
import com.donts.backend.agent.application.content.dto.DocumentEditCommand;
import com.donts.backend.agent.application.content.dto.DocumentEditOp;
import com.donts.backend.agent.application.content.dto.DocumentWriteCommand;
import com.donts.backend.agent.application.content.dto.DocumentWriteResult;
import com.donts.backend.agent.application.conversation.dto.IndexedWorkRef;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialCardKind;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.agent.infrastructure.content.source.NativeArtifactSources;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentAuthoringTools;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeDraftApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.scheduler.Schedulers;

class DocumentAuthoringServiceTest {
  private static final RunLease LEASE =
      RunLease.builder()
          .ownerId("owner-1")
          .conversationId("conv-1")
          .taskId("task-1")
          .runId("run-1")
          .goalRevision(1)
          .fencing(1)
          .sessionDigest("sess-1")
          .build();

  private static final String MATERIAL_ID = "11111111-1111-4111-8111-111111111111";
  private static final String OUTPUT_ASSET_ID = "22222222-2222-4222-8222-222222222222";
  private static final String SRC_ASSET_ID = "33333333-3333-4333-8333-333333333333";
  private static final String PREV_ASSET_ID = "44444444-4444-4444-8444-444444444444";
  private static final String HTML_ASSET_ID = "55555555-5555-4555-8555-555555555555";
  private static final String DOC_ID = "66666666-6666-4666-8666-666666666666";

  private KnowledgeApi knowledge;
  private KnowledgeEditApi edits;
  private KnowledgeDraftApi drafts;
  private ApprovalService approvals;
  private TaskFence fence;
  private TaskMaterialStore materialStore;
  private WorkspaceOutputStore workspaceOutputs;
  private ArtifactSources artifactSources;
  private ArtifactRenderer artifactRenderer;
  private AssetApi assetApi;
  private AssetUploadApi assetUploadApi;
  private DocumentAuthoringService service;

  @BeforeEach
  void setUp() {
    knowledge = mock(KnowledgeApi.class);
    edits = mock(KnowledgeEditApi.class);
    drafts = mock(KnowledgeDraftApi.class);
    approvals = mock(ApprovalService.class);
    fence = mock(TaskFence.class);
    materialStore = mock(TaskMaterialStore.class);
    workspaceOutputs = mock(WorkspaceOutputStore.class);
    artifactSources = new NativeArtifactSources();
    artifactRenderer = mock(ArtifactRenderer.class);
    assetApi = mock(AssetApi.class);
    assetUploadApi = mock(AssetUploadApi.class);

    when(fence.fenced(any(), any())).thenAnswer(inv -> ((Supplier<?>) inv.getArgument(1)).get());
    when(materialStore.materialViews(any())).thenReturn(List.of());
    when(knowledge.renderMarkdown(any()))
        .thenReturn(new KnowledgeApi.MarkdownText("rendered markdown", List.of()));
    when(knowledge.parseMarkdown(anyString(), any()))
        .thenAnswer(inv -> simpleParse(inv.getArgument(0)));

    DocumentMediaResolver mediaResolver =
        new DocumentMediaResolver(
            workspaceOutputs,
            artifactSources,
            artifactRenderer,
            providerOf(assetApi),
            providerOf(assetUploadApi));
    DocumentMarkdownCompiler markdownCompiler =
        new DocumentMarkdownCompiler(knowledge, materialStore, mediaResolver);
    DocumentBlockValidator blockValidator =
        new DocumentBlockValidator(artifactSources, artifactRenderer);
    service =
        new DocumentAuthoringService(
            knowledge, edits, drafts, approvals, fence, markdownCompiler, blockValidator);
  }

  @Test
  void bypassWriteDocCreatesDocumentInSingleTransactionAndResolvesMaterialUrls() {
    MaterialCard card =
        new MaterialCard(
            MaterialCardKind.WEB_PAGE, "example.com", "摘要", "https://example.com/guide", List.of());
    MaterialView material =
        MaterialView.builder()
            .id(MATERIAL_ID)
            .title("官方指南")
            .externalSource("tavily:https://example.com/guide")
            .card(card)
            .build();
    when(materialStore.materialViews(LEASE)).thenReturn(List.of(material));

    OperationReceipt receipt =
        OperationReceipt.builder()
            .action(ProposalKind.DOCUMENT_CREATE.getCode())
            .targetId(DOC_ID)
            .operationId(UUID.randomUUID().toString())
            .revision(1L)
            .resultHash("hash-1")
            .changedBlockIds(List.of("blk-1"))
            .build();
    when(approvals.createAutoApprovedCreate(eq(LEASE), eq("call-1"), any())).thenReturn(receipt);

    DocumentWriteCommand cmd =
        DocumentWriteCommand.builder()
            .title("架构设计")
            .markdown("详见 [参考文档](dontskb-material:" + MATERIAL_ID + ")。")
            .build();
    DocumentWriteResult result = service.write(LEASE, "call-1", cmd, ApprovalMode.BYPASS, null);

    assertThat(result).isInstanceOf(DocumentWriteResult.Applied.class);
    DocumentWriteResult.Applied applied = (DocumentWriteResult.Applied) result;
    assertThat(applied.documentId()).isEqualTo(DOC_ID);
    assertThat(applied.revision()).isEqualTo(1L);
    assertThat(applied.title()).isEqualTo("架构设计");
    assertThat(applied.changedBlockIds()).containsExactly("blk-1");

    ArgumentCaptor<String> parsedCaptor = ArgumentCaptor.forClass(String.class);
    verify(knowledge).parseMarkdown(parsedCaptor.capture(), any());
    assertThat(parsedCaptor.getValue())
        .contains("[参考文档](https://example.com/guide)")
        .doesNotContain("dontskb-material:");
  }

  @Test
  void defaultWriteDocFreezesProposalAndSignalsSuspend() {
    ProposalSummary summary =
        ProposalSummary.builder()
            .id("prop-1")
            .taskId(LEASE.taskId())
            .kind(ProposalKind.DOCUMENT_CREATE.getCode())
            .status("pending")
            .summary("新建页面：周报")
            .build();
    when(approvals.freezeCreate(eq(LEASE), eq("call-2"), any(CreateProposalContent.class)))
        .thenReturn(summary);
    when(approvals.offloadProposal(LEASE, summary)).thenReturn(summary);

    DocumentWriteCommand cmd =
        DocumentWriteCommand.builder().title("周报").markdown("本周进展顺利。").build();
    DocumentWriteResult result = service.write(LEASE, "call-2", cmd, ApprovalMode.DEFAULT, null);

    assertThat(result).isInstanceOf(DocumentWriteResult.PendingProposal.class);
    DocumentWriteResult.PendingProposal pending = (DocumentWriteResult.PendingProposal) result;
    assertThat(pending.proposalId()).isEqualTo("prop-1");
    assertThat(pending.proposalKind()).isEqualTo(ProposalKind.DOCUMENT_CREATE.getCode());
    verify(approvals, never()).createAutoApprovedCreate(any(), any(), any());
  }

  @Test
  void publishedOutputImageResolvesDirectlyFromWorkspaceOutputStoreWithoutWakingSandbox()
      throws Exception {
    WorkspaceOutputView published =
        WorkspaceOutputView.builder()
            .id("out-1")
            .relativePath("outputs/chart.png")
            .workspacePath("/home/user/workspace/outputs/chart.png")
            .fileName("chart.png")
            .role("output")
            .contentType("image/png")
            .size(12345L)
            .sha256("a".repeat(64))
            .assetId(OUTPUT_ASSET_ID)
            .sourceKind("explicit")
            .version(1)
            .build();
    when(workspaceOutputs.findByPath("owner-1", "task-1", 1L, "outputs/chart.png"))
        .thenReturn(Optional.of(published));
    when(assetApi.get("owner-1", OUTPUT_ASSET_ID))
        .thenReturn(
            AssetApi.AssetView.builder()
                .id(OUTPUT_ASSET_ID)
                .fileName("chart.png")
                .contentType("image/png")
                .size(12345L)
                .sha256("a".repeat(64))
                .createdAt(Instant.now())
                .build());

    SandboxFiles sandbox = mock(SandboxFiles.class);
    ArgumentCaptor<CreateProposalContent> createCaptor =
        ArgumentCaptor.forClass(CreateProposalContent.class);
    OperationReceipt receipt =
        OperationReceipt.builder()
            .action(ProposalKind.DOCUMENT_CREATE.getCode())
            .targetId(DOC_ID)
            .operationId(UUID.randomUUID().toString())
            .revision(1L)
            .changedBlockIds(List.of("img-1"))
            .build();
    when(approvals.createAutoApprovedCreate(eq(LEASE), eq("call-img"), createCaptor.capture()))
        .thenReturn(receipt);

    DocumentWriteCommand cmd =
        DocumentWriteCommand.builder()
            .title("数据报告")
            .markdown("概览\n\n![趋势图](outputs/chart.png)\n\n结论")
            .build();
    DocumentWriteResult result =
        service.write(LEASE, "call-img", cmd, ApprovalMode.BYPASS, sandbox);

    assertThat(result).isInstanceOf(DocumentWriteResult.Applied.class);
    verify(sandbox, never()).downloadFile(anyString());
    verifyNoInteractions(assetUploadApi);

    DocumentContent content = createCaptor.getValue().content();
    assertThat(content.editor().children())
        .anySatisfy(
            node -> {
              assertThat(node).isInstanceOf(AssetImageNode.class);
              AssetImageNode img = (AssetImageNode) node;
              assertThat(img.attributes().assetId().value()).isEqualTo(OUTPUT_ASSET_ID);
              assertThat(img.attributes().alt().value()).isEqualTo("趋势图");
            });
  }

  @Test
  void renamingDoesNotRequireAChangeToTheBody() {
    var snapshot =
        KnowledgeApi.DocumentSnapshot.builder()
            .id(DOC_ID)
            .title("旧文")
            .content(simpleParse("原文").content())
            .revision(5)
            .updatedAt(Instant.now())
            .tags(List.of())
            .build();
    when(knowledge.readSnapshot("owner-1", DOC_ID)).thenReturn(snapshot);
    // A title-only request should preview an empty operation list without touching the body.
    var rename =
        DocumentEditCommand.builder()
            .documentId(DOC_ID)
            .baseRevision(5)
            .title("新标题")
            .operations(List.of())
            .build();
    when(edits.preview(eq("owner-1"), eq(DOC_ID), any()))
        .thenThrow(
            new com.donts.backend.common.error.BusinessException(
                com.donts.backend.common.error.ErrorCode.PREVIEW_MISMATCH));
    service.edit(LEASE, "rename", rename, ApprovalMode.DEFAULT, null);
    verify(edits)
        .preview(
            eq("owner-1"),
            eq(DOC_ID),
            org.mockito.ArgumentMatchers.argThat(
                plan -> "新标题".equals(plan.title()) && plan.operations().isEmpty()));
  }

  @Test
  void editDocRejectsAmbiguousReplaceTextAndStaleBaseRevision() {
    DocumentContent currentDoc =
        new DocumentContent(
            4,
            new DocNode(
                List.of(
                    new ParagraphNode("blk-1", List.of(new TextNode("重复词出现第一次", null))),
                    new ParagraphNode("blk-2", List.of(new TextNode("重复词出现第二次，唯一词在这里", null))))));
    KnowledgeApi.DocumentSnapshot snapshot =
        KnowledgeApi.DocumentSnapshot.builder()
            .id(DOC_ID)
            .title("旧文")
            .content(currentDoc)
            .revision(5L)
            .updatedAt(Instant.now())
            .tags(List.of())
            .build();
    when(knowledge.readSnapshot("owner-1", DOC_ID)).thenReturn(snapshot);

    // 1. Stale baseRevision -> revision_conflict with currentRevision=5, zero write
    DocumentEditCommand staleCmd =
        DocumentEditCommand.builder()
            .documentId(DOC_ID)
            .baseRevision(3L)
            .operations(List.of(new DocumentEditOp.ReplaceText(null, "唯一词", "新词")))
            .build();
    DocumentWriteResult staleResult =
        service.edit(LEASE, "call-stale", staleCmd, ApprovalMode.BYPASS, null);
    assertThat(staleResult).isInstanceOf(DocumentWriteResult.Rejected.class);
    DocumentWriteResult.Rejected stale = (DocumentWriteResult.Rejected) staleResult;
    assertThat(stale.code()).isEqualTo("revision_conflict");
    assertThat(stale.currentRevision()).isEqualTo(5L);

    // 2. Ambiguous match (2 occurrences across doc) -> ambiguous_match, zero write
    DocumentEditCommand ambiguousCmd =
        DocumentEditCommand.builder()
            .documentId(DOC_ID)
            .baseRevision(5L)
            .operations(List.of(new DocumentEditOp.ReplaceText(null, "重复词", "新词")))
            .build();
    DocumentWriteResult ambiguousResult =
        service.edit(LEASE, "call-amb", ambiguousCmd, ApprovalMode.BYPASS, null);
    assertThat(ambiguousResult).isInstanceOf(DocumentWriteResult.Rejected.class);
    assertThat(((DocumentWriteResult.Rejected) ambiguousResult).code())
        .isEqualTo("ambiguous_match");

    // 3. Not found -> not_found, zero write
    DocumentEditCommand missingCmd =
        DocumentEditCommand.builder()
            .documentId(DOC_ID)
            .baseRevision(5L)
            .operations(List.of(new DocumentEditOp.ReplaceText(null, "不存在的文本", "新词")))
            .build();
    DocumentWriteResult missingResult =
        service.edit(LEASE, "call-miss", missingCmd, ApprovalMode.BYPASS, null);
    assertThat(missingResult).isInstanceOf(DocumentWriteResult.Rejected.class);
    assertThat(((DocumentWriteResult.Rejected) missingResult).code()).isEqualTo("not_found");
    verify(edits, never()).preview(any(), any(), any());
    verify(approvals, never()).createAutoApprovedEdit(any(), any(), any(), any());

    // 4. Unique match -> targets only blk-2 and preserves blk-1
    DocumentContent afterDoc =
        new DocumentContent(
            4,
            new DocNode(
                List.of(
                    new ParagraphNode("blk-1", List.of(new TextNode("重复词出现第一次", null))),
                    new ParagraphNode("blk-2", List.of(new TextNode("重复词出现第二次，新词在这里", null))))));
    ContentEditPreview preview =
        ContentEditPreview.builder()
            .digest("digest-1")
            .changedBlockIds(List.of("blk-2"))
            .warnings(List.of())
            .build();
    KnowledgeEditApi.PreparedEdit prepared =
        new KnowledgeEditApi.PreparedEdit(
            snapshot, new KnowledgeEditApi.ProposedDocument("旧文", afterDoc), preview);
    ArgumentCaptor<ContentEditPlan> planCaptor = ArgumentCaptor.forClass(ContentEditPlan.class);
    when(edits.preview(eq("owner-1"), eq(DOC_ID), planCaptor.capture())).thenReturn(prepared);
    OperationReceipt editReceipt =
        OperationReceipt.builder()
            .action(ProposalKind.DOCUMENT_EDIT.getCode())
            .targetId(DOC_ID)
            .operationId(UUID.randomUUID().toString())
            .revision(6L)
            .changedBlockIds(List.of("blk-2"))
            .build();
    when(approvals.createAutoApprovedEdit(
            eq(LEASE), eq("call-ok"), eq(DOC_ID), any(EditProposalContent.class)))
        .thenReturn(Optional.of(editReceipt));

    DocumentEditCommand uniqueCmd =
        DocumentEditCommand.builder()
            .documentId(DOC_ID)
            .baseRevision(5L)
            .operations(List.of(new DocumentEditOp.ReplaceText(null, "唯一词", "新词")))
            .build();
    DocumentWriteResult okResult =
        service.edit(LEASE, "call-ok", uniqueCmd, ApprovalMode.BYPASS, null);
    assertThat(okResult).isInstanceOf(DocumentWriteResult.Applied.class);
    assertThat(planCaptor.getValue().operations())
        .singleElement()
        .isEqualTo(new ContentEditOperation.Text("blk-2", "唯一词", "新词", 1));
  }

  @Test
  void mermaidValidationHardRejectsParseErrorAndSoftDegradesWhenE2bUnavailableOrUnconfigured() {
    String mermaidMd = "说明\n\n```mermaid\ngraph TD\n  A --> B\n```";

    // 1. E2B configured + MERMAID_PARSE_FAILED -> hard reject with line/col, zero proposals
    when(artifactRenderer.isConfigured(LEASE)).thenReturn(true);
    DraftIssue parseIssue =
        new DraftIssue(
            ArtifactIssueCode.MERMAID_PARSE_FAILED.getCode(),
            "/source",
            "syntax error",
            Map.of("line", 2, "column", 4),
            Map.of());
    when(artifactRenderer.renderOutcome(eq(LEASE), eq(ArtifactKind.MERMAID), any(), any()))
        .thenThrow(new ArtifactSourceException(parseIssue));

    DocumentWriteCommand cmd =
        DocumentWriteCommand.builder().title("流程图").markdown(mermaidMd).build();
    DocumentWriteResult rejected = service.write(LEASE, "call-m1", cmd, ApprovalMode.BYPASS, null);
    assertThat(rejected).isInstanceOf(DocumentWriteResult.Rejected.class);
    DocumentWriteResult.Rejected rej = (DocumentWriteResult.Rejected) rejected;
    assertThat(rej.code()).isEqualTo("MERMAID_PARSE_FAILED");
    assertThat(rej.details()).containsEntry("line", 2);
    verify(approvals, never()).createAutoApprovedCreate(any(), any(), any());

    // 2. E2B configured + RENDERER_UNAVAILABLE -> soft degrade with warning
    DraftIssue unavail =
        new DraftIssue(
            ArtifactIssueCode.RENDERER_UNAVAILABLE.getCode(),
            "/source",
            "renderer unavailable",
            null,
            Map.of());
    when(artifactRenderer.renderOutcome(eq(LEASE), eq(ArtifactKind.MERMAID), any(), any()))
        .thenThrow(new ArtifactSourceException(unavail));
    OperationReceipt receipt =
        OperationReceipt.builder()
            .action(ProposalKind.DOCUMENT_CREATE.getCode())
            .targetId(DOC_ID)
            .operationId(UUID.randomUUID().toString())
            .revision(1L)
            .changedBlockIds(List.of("b1"))
            .build();
    when(approvals.createAutoApprovedCreate(eq(LEASE), anyString(), any())).thenReturn(receipt);

    DocumentWriteResult softUnavail =
        service.write(LEASE, "call-m2", cmd, ApprovalMode.BYPASS, null);
    assertThat(softUnavail).isInstanceOf(DocumentWriteResult.Applied.class);
    assertThat(((DocumentWriteResult.Applied) softUnavail).warnings())
        .contains("mermaid_unverified_e2b_unavailable");

    // 3. E2B not configured -> soft degrade without calling renderOutcome
    when(artifactRenderer.isConfigured(LEASE)).thenReturn(false);
    DocumentWriteResult softUnconf =
        service.write(LEASE, "call-m3", cmd, ApprovalMode.BYPASS, null);
    assertThat(softUnconf).isInstanceOf(DocumentWriteResult.Applied.class);
    assertThat(((DocumentWriteResult.Applied) softUnconf).warnings())
        .contains("mermaid_unverified_e2b_not_configured");
  }

  @Test
  void nativeDrawioAndHtmlEmbedMarkersAndInlineFencesProduceNativeTiptapNodes() throws Exception {
    byte[] png = samplePng();
    String drawioXml =
        "<mxfile><diagram id=\"p1\" name=\"架构\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"Service\" style=\"rounded=1;\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"20\" y=\"20\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>";
    String htmlDoc = "<!DOCTYPE html><html><body><h1>Demo</h1></body></html>";

    when(assetApi.get("owner-1", SRC_ASSET_ID))
        .thenReturn(
            AssetApi.AssetView.builder()
                .id(SRC_ASSET_ID)
                .fileName("arch.drawio")
                .contentType("text/plain")
                .size(120L)
                .sha256("a".repeat(64))
                .build());
    when(assetApi.get("owner-1", PREV_ASSET_ID))
        .thenReturn(
            AssetApi.AssetView.builder()
                .id(PREV_ASSET_ID)
                .fileName("arch.png")
                .contentType("image/png")
                .size(png.length)
                .sha256("b".repeat(64))
                .build());
    when(assetApi.get("owner-1", HTML_ASSET_ID))
        .thenReturn(
            AssetApi.AssetView.builder()
                .id(HTML_ASSET_ID)
                .fileName("demo.html")
                .contentType("text/html")
                .size(htmlDoc.length())
                .sha256("c".repeat(64))
                .build());

    when(artifactRenderer.isConfigured(LEASE)).thenReturn(true);
    when(artifactRenderer.renderOutcome(eq(LEASE), eq(ArtifactKind.DRAWIO), any(), any()))
        .thenReturn(
            new RenderOutcome(List.of(new RenderedPage("架构", png, 800, 600)), false, List.of()));
    when(artifactRenderer.renderOutcome(eq(LEASE), eq(ArtifactKind.HTML), any(), any()))
        .thenReturn(
            new RenderOutcome(List.of(new RenderedPage("HTML", png, 800, 600)), false, List.of()));
    when(assetUploadApi.uploadOnce(eq("owner-1"), anyString(), anyString(), anyString(), any()))
        .thenAnswer(
            inv -> {
              String fileName = inv.getArgument(2);
              String mime = inv.getArgument(3);
              byte[] bytes = inv.getArgument(4);
              return AssetApi.AssetView.builder()
                  .id(UUID.randomUUID().toString())
                  .fileName(fileName)
                  .contentType(mime)
                  .size(bytes.length)
                  .sha256("d".repeat(64))
                  .build();
            });

    ArgumentCaptor<CreateProposalContent> createCaptor =
        ArgumentCaptor.forClass(CreateProposalContent.class);
    OperationReceipt receipt =
        OperationReceipt.builder()
            .action(ProposalKind.DOCUMENT_CREATE.getCode())
            .targetId(DOC_ID)
            .operationId(UUID.randomUUID().toString())
            .revision(1L)
            .changedBlockIds(List.of("d1", "h1", "d2", "h2"))
            .build();
    when(approvals.createAutoApprovedCreate(eq(LEASE), eq("call-native"), createCaptor.capture()))
        .thenReturn(receipt);

    String markdown =
        "![标记架构图](dontskb-diagram:"
            + SRC_ASSET_ID
            + ":"
            + PREV_ASSET_ID
            + ")\n\n"
            + "![标记页面](dontskb-html:"
            + HTML_ASSET_ID
            + "?externalResources=false)\n\n"
            + "```drawio\n"
            + drawioXml
            + "\n```\n\n"
            + "```html\n"
            + htmlDoc
            + "\n```";
    DocumentWriteCommand cmd =
        DocumentWriteCommand.builder().title("原生多模态文档").markdown(markdown).build();
    DocumentWriteResult result =
        service.write(LEASE, "call-native", cmd, ApprovalMode.BYPASS, null);

    assertThat(result).isInstanceOf(DocumentWriteResult.Applied.class);
    List<EditorNode> children = createCaptor.getValue().content().editor().children();
    long diagramCount = children.stream().filter(DiagramNode.class::isInstance).count();
    long htmlCount = children.stream().filter(HtmlEmbedNode.class::isInstance).count();
    assertThat(diagramCount).isEqualTo(2);
    assertThat(htmlCount).isEqualTo(2);
    DiagramNode firstDiagram =
        children.stream()
            .filter(DiagramNode.class::isInstance)
            .map(DiagramNode.class::cast)
            .findFirst()
            .orElseThrow();
    assertThat(firstDiagram.attributes().sourceAssetId().value()).isEqualTo(SRC_ASSET_ID);
    assertThat(firstDiagram.attributes().previewAssetId().value()).isEqualTo(PREV_ASSET_ID);
    HtmlEmbedNode firstHtml =
        children.stream()
            .filter(HtmlEmbedNode.class::isInstance)
            .map(HtmlEmbedNode.class::cast)
            .findFirst()
            .orElseThrow();
    assertThat(firstHtml.attributes().assetId().value()).isEqualTo(HTML_ASSET_ID);
    assertThat(firstHtml.attributes().externalResources().value()).isFalse();
  }

  @Test
  @Timeout(5)
  void writeRewritesMaterialLinksWithUnmatchedBackticksWithoutHanging() {
    MaterialCard card =
        new MaterialCard(
            MaterialCardKind.WEB_PAGE,
            "docs.example.com",
            "摘要",
            "https://docs.example.com/guide",
            List.of());
    MaterialView material =
        MaterialView.builder()
            .id(MATERIAL_ID)
            .title("指南")
            .externalSource("tavily:https://docs.example.com/guide")
            .card(card)
            .build();
    when(materialStore.materialViews(LEASE)).thenReturn(List.of(material));
    OperationReceipt receipt =
        OperationReceipt.builder()
            .action(ProposalKind.DOCUMENT_CREATE.getCode())
            .targetId(DOC_ID)
            .operationId("op-bt")
            .revision(1L)
            .changedBlockIds(List.of("blk-bt"))
            .build();
    when(approvals.createAutoApprovedCreate(eq(LEASE), eq("call-bt"), any())).thenReturn(receipt);

    String markdown =
        "未闭合反引号 ` 示例与 [外部指南](dontskb-material:"
            + MATERIAL_ID
            + ")\n"
            + "未闭合双反引号 `` 与 `[行内代码保留](dontskb-material:"
            + MATERIAL_ID
            + ")` 及 [第二链接](dontskb-material:"
            + MATERIAL_ID
            + ") 结束。";
    DocumentWriteCommand cmd =
        DocumentWriteCommand.builder().title("反引号边界测试").markdown(markdown).build();
    DocumentWriteResult result = service.write(LEASE, "call-bt", cmd, ApprovalMode.BYPASS, null);

    assertThat(result).isInstanceOf(DocumentWriteResult.Applied.class);
    ArgumentCaptor<String> parsedMarkdown = ArgumentCaptor.forClass(String.class);
    verify(knowledge).parseMarkdown(parsedMarkdown.capture(), any());
    assertThat(parsedMarkdown.getValue())
        .contains("[外部指南](https://docs.example.com/guide)")
        .contains("[第二链接](https://docs.example.com/guide)")
        .contains("`[行内代码保留](dontskb-material:" + MATERIAL_ID + ")`");
  }

  @Test
  void editReplaceTextIgnoresBlocksWithoutBlockId() {
    ParagraphNode orphanBlock = mock(ParagraphNode.class);
    when(orphanBlock.blockId()).thenReturn(null);
    when(orphanBlock.children()).thenReturn(List.of(new TextNode("待替换关键字 仅无ID块文本", null)));
    ParagraphNode validBlock =
        new ParagraphNode("blk-valid", List.of(new TextNode("待替换关键字", null)));
    DocumentContent current = new DocumentContent(4, new DocNode(List.of(orphanBlock, validBlock)));
    KnowledgeApi.DocumentSnapshot snapshot =
        KnowledgeApi.DocumentSnapshot.builder()
            .id(DOC_ID)
            .title("标题")
            .content(current)
            .revision(3L)
            .updatedAt(Instant.now())
            .tags(List.of())
            .build();
    when(knowledge.readSnapshot("owner-1", DOC_ID)).thenReturn(snapshot);

    DocumentEditCommand orphanOnlyCmd =
        DocumentEditCommand.builder()
            .documentId(DOC_ID)
            .baseRevision(3L)
            .operations(List.of(new DocumentEditOp.ReplaceText(null, "仅无ID块文本", "新文本")))
            .build();
    DocumentWriteResult orphanOnlyResult =
        service.edit(LEASE, "call-orphan-only", orphanOnlyCmd, ApprovalMode.BYPASS, null);
    assertThat(orphanOnlyResult).isInstanceOf(DocumentWriteResult.Rejected.class);
    assertThat(((DocumentWriteResult.Rejected) orphanOnlyResult).code()).isEqualTo("not_found");

    ContentEditPreview preview =
        ContentEditPreview.builder()
            .digest("digest-null-blk")
            .changedBlockIds(List.of("blk-valid"))
            .warnings(List.of())
            .build();
    KnowledgeEditApi.PreparedEdit prepared =
        new KnowledgeEditApi.PreparedEdit(
            snapshot, new KnowledgeEditApi.ProposedDocument("标题", current), preview);
    ArgumentCaptor<ContentEditPlan> planCaptor = ArgumentCaptor.forClass(ContentEditPlan.class);
    when(edits.preview(eq("owner-1"), eq(DOC_ID), planCaptor.capture())).thenReturn(prepared);
    OperationReceipt receipt =
        OperationReceipt.builder()
            .action(ProposalKind.DOCUMENT_EDIT.getCode())
            .targetId(DOC_ID)
            .operationId("op-null-blk")
            .revision(4L)
            .changedBlockIds(List.of("blk-valid"))
            .build();
    when(approvals.createAutoApprovedEdit(
            eq(LEASE), eq("call-null-blk"), eq(DOC_ID), any(EditProposalContent.class)))
        .thenReturn(Optional.of(receipt));

    DocumentEditCommand cmd =
        DocumentEditCommand.builder()
            .documentId(DOC_ID)
            .baseRevision(3L)
            .operations(List.of(new DocumentEditOp.ReplaceText(null, "待替换关键字", "已替换关键字")))
            .build();
    DocumentWriteResult result =
        service.edit(LEASE, "call-null-blk", cmd, ApprovalMode.BYPASS, null);

    assertThat(result).isInstanceOf(DocumentWriteResult.Applied.class);
    assertThat(planCaptor.getValue().operations())
        .singleElement()
        .isEqualTo(new ContentEditOperation.Text("blk-valid", "待替换关键字", "已替换关键字", 1));
  }

  @Test
  void writeDocToolSchemaDoesNotExposeUnusedParentId() {
    DocumentAuthoringTools tools =
        new DocumentAuthoringTools(service, knowledge, fence, null, Schedulers.immediate());
    var toolkit = tools.toolkit(LEASE, () -> true, ApprovalMode.DEFAULT, null, null);
    @SuppressWarnings("unchecked")
    Map<String, Object> properties =
        (Map<String, Object>)
            toolkit.getTool(AgentToolNames.WRITE_DOC).getParameters().get("properties");
    assertThat(properties).containsKeys("title", "markdown").doesNotContainKey("parentId");
  }

  @Test
  void markdownCompilerResolvesCaptureAndUppercaseMaterialShortHandlesToSourceUrls() {
    String captureId = UUID.randomUUID().toString();
    MaterialCard webCard =
        new MaterialCard(
            MaterialCardKind.WEB_PAGE, "example.com", "摘要", "https://example.com/guide", List.of());
    MaterialView webMaterial =
        MaterialView.builder().id(MATERIAL_ID).title("官方指南").card(webCard).build();
    MaterialCard capCard =
        new MaterialCard(
            MaterialCardKind.CAPTURE, "收藏链接", "摘要", "https://example.com/captured", List.of());
    MaterialView capMaterial =
        MaterialView.builder()
            .id(UUID.randomUUID().toString())
            .captureId(captureId)
            .title("收藏文章")
            .card(capCard)
            .build();
    when(materialStore.materialViews(LEASE)).thenReturn(List.of(webMaterial, capMaterial));

    ConversationStore convStore = mock(ConversationStore.class);
    when(convStore.findMaterialHandleMap(LEASE.ownerId(), LEASE.conversationId()))
        .thenReturn(Map.of("m1", MATERIAL_ID));
    WorkRefSummary capSummary =
        WorkRefSummary.builder()
            .ref(new CaptureRef(captureId, 1L))
            .title("收藏文章")
            .versionLabel("r1")
            .sourceTaskId(LEASE.taskId())
            .goalRevision(1L)
            .touchedAt(Instant.EPOCH)
            .build();
    when(convStore.listIndexedReferences(
            LEASE.ownerId(), LEASE.conversationId(), null, WorkRefType.CAPTURE, 100))
        .thenReturn(List.of(new IndexedWorkRef("row-c2", "c2", capSummary)));

    DocumentMediaResolver mediaResolver =
        new DocumentMediaResolver(
            workspaceOutputs,
            artifactSources,
            artifactRenderer,
            providerOf(assetApi),
            providerOf(assetUploadApi));
    DocumentMarkdownCompiler compiler =
        new DocumentMarkdownCompiler(
            knowledge, materialStore, mediaResolver, providerOf(convStore), null);
    compiler.compileDocument(
        LEASE,
        "op-short-handles",
        "参考 [指南](dontskb-material:M1) 与 [收藏](dontskb-material:c2)。",
        null,
        new java.util.LinkedHashSet<>());

    ArgumentCaptor<String> parsedCaptor = ArgumentCaptor.forClass(String.class);
    verify(knowledge).parseMarkdown(parsedCaptor.capture(), any());
    assertThat(parsedCaptor.getValue())
        .contains("[指南](https://example.com/guide)")
        .contains("[收藏](https://example.com/captured)")
        .doesNotContain("dontskb-material:");
  }

  private static KnowledgeApi.MarkdownConversion simpleParse(String markdown) {
    List<EditorNode> nodes = new java.util.ArrayList<>();
    String normalized = markdown.replace("\r\n", "\n");
    if (normalized.contains("```mermaid")) {
      int start = normalized.indexOf("```mermaid") + "```mermaid".length();
      int end = normalized.indexOf("```", start);
      String code = normalized.substring(start, end).strip();
      CodeBlockAttributes attrs =
          new CodeBlockAttributes(
              com.donts.backend.knowledge.domain.content.editor.model.FieldValue.of(
                  UUID.randomUUID().toString()),
              com.donts.backend.knowledge.domain.content.editor.model.FieldValue.of("mermaid"),
              com.donts.backend.knowledge.domain.content.editor.model.FieldValue.absent(),
              com.donts.backend.knowledge.domain.content.editor.model.FieldValue.absent(),
              com.donts.backend.knowledge.domain.content.editor.model.FieldValue.absent());
      nodes.add(new CodeBlockNode(attrs, null, List.of(new TextNode(code, null)), null));
    } else if (!normalized.isBlank()) {
      nodes.add(
          new ParagraphNode(
              UUID.randomUUID().toString(), List.of(new TextNode(normalized.strip(), null))));
    }
    return new KnowledgeApi.MarkdownConversion(
        new DocumentContent(4, new DocNode(nodes)), List.of());
  }

  private static byte[] samplePng() throws Exception {
    BufferedImage image = new BufferedImage(800, 600, BufferedImage.TYPE_INT_RGB);
    Graphics2D g = image.createGraphics();
    g.setColor(Color.WHITE);
    g.fillRect(0, 0, 800, 600);
    g.setColor(Color.BLUE);
    g.fillRect(50, 50, 200, 120);
    g.dispose();
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    ImageIO.write(image, "png", out);
    return out.toByteArray();
  }

  @SuppressWarnings("unchecked")
  private static <T> ObjectProvider<T> providerOf(T instance) {
    ObjectProvider<T> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(instance);
    return provider;
  }
}
