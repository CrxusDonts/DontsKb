package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.*;
import com.donts.backend.agent.application.approval.dto.*;
import com.donts.backend.agent.application.approval.port.*;
import com.donts.backend.agent.application.content.*;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.mcp.port.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.*;
import com.donts.backend.asset.api.*;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.*;
import com.donts.backend.knowledge.api.edit.*;
import com.donts.backend.knowledge.application.content.*;
import com.donts.backend.knowledge.application.contentdraft.*;
import com.donts.backend.knowledge.application.document.*;
import com.donts.backend.knowledge.application.exchange.markdown.*;
import com.donts.backend.knowledge.domain.content.editor.model.text.*;
import com.donts.backend.knowledge.domain.content.model.*;
import com.donts.backend.knowledge.infrastructure.content.markdown.*;
import java.util.*;
import java.util.concurrent.atomic.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.ObjectProvider;

class CandidateApprovalBoundaryTest {
  final AtomicInteger depth = new AtomicInteger();
  final TaskFence tasks = mock(TaskFence.class);
  final KnowledgeApi knowledge = mock(KnowledgeApi.class);
  final KnowledgeEditApi edits = mock(KnowledgeEditApi.class);
  final ApprovalStore proposals = mock(ApprovalStore.class);
  final ObjectProvider<AssetUploadApi> uploads = mock(ObjectProvider.class);
  final DocumentCandidateTest.MemoryStore store = new DocumentCandidateTest.MemoryStore();
  final ApprovalService approvals =
      new ApprovalService(
          proposals,
          mock(ProposalDecisions.class),
          mock(ExternalActionStore.class),
          knowledge,
          mock(CaptureAgentApi.class),
          tasks,
          uploads);
  final ContentDrafts drafts =
      new ContentDrafts(
          new MarkdownExchangeService(
              new CommonMarkMarkdownCodec(),
              mock(DocumentService.class),
              mock(ObjectProvider.class)),
          new DocumentAssetValidator(mock(ObjectProvider.class)));
  final DocumentCandidates candidates =
      new DocumentCandidates(
          store,
          drafts,
          knowledge,
          edits,
          approvals,
          mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class),
          tasks,
          mock(com.donts.backend.agent.application.capability.port.CapabilityStore.class));
  final RunLease lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();

  @BeforeEach
  void setup() {
    when(tasks.fenced(any(), any()))
        .thenAnswer(
            i -> {
              depth.incrementAndGet();
              try {
                return ((Supplier<?>) i.getArgument(1)).get();
              } finally {
                depth.decrementAndGet();
              }
            });
    when(knowledge.renderMarkdown(any()))
        .thenAnswer(
            i ->
                new KnowledgeApi.MarkdownText(
                    ((DocumentContent) i.getArgument(0)).plainText(), List.of()));
  }

  @Test
  void largeCandidateIsFrozenAtomicallyButAssetUploadRunsOutsideTheFencedTransaction() {
    AtomicReference<CreateProposalContent> frozen = new AtomicReference<>();
    AtomicInteger uploadsPerformed = new AtomicInteger();
    when(proposals.prepare(any()))
        .thenAnswer(
            i -> {
              assertThat(depth.get()).isPositive();
              PrepareProposalCommand cmd = i.getArgument(0);
              frozen.set(((DocumentCreateContent) cmd.content()).payload());
              return ProposalSummary.builder().id("proposal").status("pending").build();
            });
    when(proposals.body("owner", "proposal")).thenAnswer(i -> JsonUtils.toJson(frozen.get()));
    AssetUploadApi api = mock(AssetUploadApi.class);
    when(uploads.getIfAvailable()).thenReturn(api);
    when(api.uploadOnce(any(), any(), any(), any(), any()))
        .thenAnswer(
            i -> {
              assertThat(depth.get())
                  .as("object storage must run outside JDBC/fenced transaction")
                  .isZero();
              uploadsPerformed.incrementAndGet();
              return AssetApi.AssetView.builder().id("asset").build();
            });
    CandidateCommand command =
        CandidateCommand.builder()
            .mode(CandidateMode.CREATE)
            .title("长文章")
            .format("markdown")
            .body("# 标题\n\n" + "x".repeat(20000))
            .build();
    CandidateView candidate = candidates.prepare(lease, "prepare", command);
    assertThat(candidate.status()).isEqualTo("ready");
    assertThat(
            candidates
                .request(lease, "request", candidate.candidateId(), 1, candidate.digest())
                .proposal()
                .id())
        .isEqualTo("proposal");
    assertThat(uploadsPerformed).hasValue(1);
    assertThat(store.data.get(candidate.candidateId()).state()).isEqualTo(CandidateState.SUBMITTED);
    assertThat(frozen.get().content().editor().children().getFirst())
        .isInstanceOf(HeadingNode.class);
  }

  @Test
  void requestingApprovalFreezesTheExactPreparedEditWithoutReinterpretingThePlan() {
    String doc = "11111111-1111-4111-8111-111111111111";
    DocumentContent before =
        new DocumentContent(
            4, new DocNode(List.of(new ParagraphNode("p", List.of(new TextNode("原文", null))))));
    DocumentContent expected =
        new DocumentContent(
            4, new DocNode(List.of(new ParagraphNode("p", List.of(new TextNode("批准前候选", null))))));
    DocumentContent unexpected =
        new DocumentContent(
            4, new DocNode(List.of(new ParagraphNode("p", List.of(new TextNode("不应重新预览", null))))));
    var snapshot =
        KnowledgeApi.DocumentSnapshot.builder()
            .id(doc)
            .title("标题")
            .content(before)
            .revision(12)
            .tags(List.of())
            .build();
    var preview =
        ContentEditPreview.builder()
            .documentId(doc)
            .baseRevision(12)
            .digest("a".repeat(64))
            .changedBlockIds(List.of("p"))
            .warnings(List.of())
            .build();
    var first =
        new KnowledgeEditApi.PreparedEdit(
            snapshot, new KnowledgeEditApi.ProposedDocument("标题", expected), preview);
    var changed =
        new KnowledgeEditApi.PreparedEdit(
            snapshot, new KnowledgeEditApi.ProposedDocument("标题", unexpected), preview);
    when(knowledge.readSnapshot("owner", doc)).thenReturn(snapshot);
    when(edits.preview(any(), any(), any())).thenReturn(first, changed);
    when(edits.currentRevision("owner", doc, 12)).thenReturn(true);
    AtomicReference<EditProposalContent> frozen = new AtomicReference<>();
    when(proposals.prepare(any()))
        .thenAnswer(
            i -> {
              PrepareProposalCommand cmd = i.getArgument(0);
              frozen.set(((DocumentEditContent) cmd.content()).payload());
              return ProposalSummary.builder().id("proposal").status("pending").build();
            });
    when(proposals.body("owner", "proposal")).thenAnswer(i -> JsonUtils.toJson(frozen.get()));
    CandidateCommand command =
        CandidateCommand.builder()
            .mode(CandidateMode.EDIT)
            .documentId(doc)
            .baseRevision(12L)
            .operations(
                List.of(
                    Map.of(
                        "type",
                        "replace_text",
                        "blockId",
                        "p",
                        "text",
                        "原文",
                        "replacement",
                        "批准前候选")))
            .build();
    CandidateView candidate = candidates.prepare(lease, "prepare", command);
    assertThat(candidate.status()).isEqualTo("ready");
    candidates.request(lease, "request", candidate.candidateId(), 1, candidate.digest());
    assertThat(frozen.get().prepared().candidate().content()).isEqualTo(expected);
  }

  @Test
  void semanticListConversionFreezesItsCompiledNativePlanAndVisibleLossWarning() {
    String doc = "11111111-1111-4111-8111-111111111111";
    var paragraph = new ParagraphNode("p", List.of(new TextNode("保留任务", null)));
    var item =
        com.donts.backend.knowledge.api.content.TiptapNodes.node(
            "taskItem", Map.of("blockId", "item", "checked", true), null, List.of(paragraph), null);
    var list =
        com.donts.backend.knowledge.api.content.TiptapNodes.node(
            "taskList", Map.of("blockId", "list"), null, List.of(item), null);
    var body = new DocumentContent(4, new DocNode(List.of(list)));
    var snapshot =
        KnowledgeApi.DocumentSnapshot.builder()
            .id(doc)
            .title("原文")
            .content(body)
            .revision(1)
            .tags(List.of())
            .build();
    when(knowledge.readSnapshot("owner", doc)).thenReturn(snapshot);
    var compiler =
        new com.donts.backend.knowledge.application.contentedit.ContentEditCompiler(
            new MarkdownExchangeService(
                new CommonMarkMarkdownCodec(),
                mock(DocumentService.class),
                mock(ObjectProvider.class)));
    when(edits.preview(eq("owner"), eq(doc), any()))
        .thenAnswer(
            invocation -> {
              var plan = (ContentEditPlan) invocation.getArgument(2);
              var domain =
                  com.donts.backend.knowledge.domain.document.model.Document.createWithId(
                      doc, "owner", "原文", body, java.time.Instant.EPOCH);
              var compiled = compiler.compile(domain, plan, compiler.requestHash(plan));
              return new KnowledgeEditApi.PreparedEdit(
                  snapshot,
                  new KnowledgeEditApi.ProposedDocument(compiled.title(), compiled.content()),
                  compiled.preview());
            });
    when(edits.currentRevision("owner", doc, 1)).thenReturn(true);
    AtomicReference<EditProposalContent> frozen = new AtomicReference<>();
    when(proposals.prepare(any()))
        .thenAnswer(
            invocation -> {
              PrepareProposalCommand cmd = invocation.getArgument(0);
              frozen.set(((DocumentEditContent) cmd.content()).payload());
              return ProposalSummary.builder().id("proposal").status("pending").build();
            });
    when(proposals.body("owner", "proposal"))
        .thenAnswer(invocation -> JsonUtils.toJson(frozen.get()));
    var command =
        CandidateCommand.builder()
            .mode(CandidateMode.EDIT)
            .documentId(doc)
            .baseRevision(1L)
            .operations(
                List.of(
                    Map.of(
                        "type",
                        "edit_list",
                        "blockId",
                        "list",
                        "action",
                        "convert",
                        "kind",
                        "bulletList")))
            .build();
    var candidate = candidates.prepare(lease, "semantic", command);
    assertThat(candidate.status()).isEqualTo("ready");
    assertThat(candidate.warnings())
        .anySatisfy(w -> assertThat(w.code()).isEqualTo("TASK_CHECKED_STATE_REMOVED"));
    candidates.request(lease, "ask-semantic", candidate.candidateId(), 1, candidate.digest());
    assertThat(frozen.get().plan().operations())
        .singleElement()
        .isInstanceOf(ContentEditOperation.Replace.class);
    assertThat(frozen.get().prepared().preview().warnings())
        .anySatisfy(w -> assertThat(w.code()).isEqualTo("TASK_CHECKED_STATE_REMOVED"));
    assertThat(
            frozen
                .get()
                .prepared()
                .candidate()
                .content()
                .editor()
                .children()
                .getFirst()
                .children()
                .getFirst()
                .children())
        .containsExactly(paragraph);
  }
}
