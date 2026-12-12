package com.donts.backend.agent.application.conversation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.conversation.dto.IndexedWorkRef;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.ConversationReadMaterial;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class CitationHandleResolverTest {
  private static final String OWNER = "owner-1";
  private static final String CONV = "conv-1";
  private static final String TASK = "task-2";
  private static final String PREV_TASK = "task-1";
  private static final String DOC_ID = "3f2f3c41-9d2a-4c3f-a8c6-1234567890ab";
  private static final String CAP_ID = "c8e12a90-4b7d-4e21-8f03-abcdef012345";
  private static final String MAT_ID = "51bec8fe-d019-4bc4-8aaf-c6620c96645c";

  private ConversationStore conversations;
  private ConversationWorkingSetStore workingSets;
  private TaskMaterialStore materialStore;
  private ApprovalStore approvals;
  private KnowledgeApi knowledge;
  private CaptureAgentApi captures;
  private KnowledgeMaterials knowledgeMaterials;
  private CitationHandleResolver resolver;
  private RunLease lease;

  @BeforeEach
  void setUp() {
    conversations = mock(ConversationStore.class);
    workingSets = mock(ConversationWorkingSetStore.class);
    materialStore = mock(TaskMaterialStore.class);
    approvals = mock(ApprovalStore.class);
    knowledge = mock(KnowledgeApi.class);
    captures = mock(CaptureAgentApi.class);
    knowledgeMaterials =
        new KnowledgeMaterials(
            knowledge, captures, mock(MaterialContentReader.class), materialStore, null, null);
    resolver =
        new CitationHandleResolver(
            conversations, workingSets, materialStore, approvals, knowledgeMaterials);
    lease =
        RunLease.builder()
            .runId("run-1")
            .taskId(TASK)
            .conversationId(CONV)
            .ownerId(OWNER)
            .sessionDigest("digest-1")
            .fencing(1L)
            .goalRevision(1L)
            .build();
    when(conversations.findMaterialHandleMap(OWNER, CONV)).thenReturn(Map.of());
    when(materialStore.readMaterialIds(OWNER, TASK, 1L)).thenReturn(Set.of());
    when(materialStore.material(eq(lease), any(), anyLong())).thenReturn(Optional.empty());
    when(materialStore.findConversationReadMaterial(eq(OWNER), eq(CONV), any(), anyLong()))
        .thenReturn(Optional.empty());
    when(workingSets.documentReads(OWNER, CONV)).thenReturn(List.of());
    when(workingSets.productFacts(OWNER, CONV)).thenReturn(List.of());
    when(approvals.listForTask(OWNER, TASK)).thenReturn(List.of());
  }

  @Test
  void aSearchHitCannotBorrowEvidenceFromAnOlderRevision() {
    DocumentRef hit = new DocumentRef(DOC_ID, 3L);
    when(conversations.findReferenceByHandle(OWNER, CONV, "d3"))
        .thenReturn(Optional.of(new IndexedWorkRef("row-d3", "d3", summary(hit, "未读版本", "r3"))));
    when(workingSets.documentReads(OWNER, CONV))
        .thenReturn(List.of(summary(new DocumentRef(DOC_ID, 2), "旧版", "r2")));
    when(materialStore.findConversationReadMaterial(OWNER, CONV, DOC_ID, 3L))
        .thenReturn(
            Optional.of(
                new ConversationReadMaterial(new MaterialRef(PREV_TASK, MAT_ID, "hash"), 2L, 88)));
    assertThat(resolver.liveResolver(lease).apply("d3")).isNull();
    verify(materialStore, never()).saveMaterial(any(), any());
  }

  @Test
  void expandsReadDocumentHandleByLazilyFreezingOnceAndCaching() {
    DocumentRef docRef = new DocumentRef(DOC_ID, 3L);
    when(conversations.findReferenceByHandle(OWNER, CONV, "d3"))
        .thenReturn(Optional.of(new IndexedWorkRef("row-d3", "d3", summary(docRef, "架构方案", "r3"))));
    when(workingSets.documentReads(OWNER, CONV)).thenReturn(List.of(summary(docRef, "架构方案", "r3")));
    stubDocumentSnapshot(DOC_ID, "架构方案", 3L, "# 架构方案\n\n核心结论");
    when(materialStore.saveMaterial(eq(lease), any()))
        .thenAnswer(inv -> inv.getArgument(1, MaterialContent.class));

    Function<String, String> live = resolver.liveResolver(lease);
    String first = live.apply("d3");
    String second = live.apply("D3");

    assertThat(first).isNotBlank();
    assertThat(UUID.fromString(first)).isNotNull();
    assertThat(second).isEqualTo(first);
    verify(materialStore, times(1)).saveMaterial(eq(lease), any());
    verify(materialStore, times(1)).recordRead(eq(lease), eq(first), eq(0), anyInt());
  }

  @Test
  void expandsAuthoredDocumentHandleAfterAppliedEdit() {
    DocumentRef docRef = new DocumentRef(DOC_ID, 4L);
    when(conversations.findReferenceByHandle(OWNER, CONV, "d3"))
        .thenReturn(Optional.of(new IndexedWorkRef("row-d3", "d3", summary(docRef, "架构方案", "r4"))));
    OperationReceipt receipt =
        OperationReceipt.builder()
            .action(ProposalKind.DOCUMENT_EDIT.getCode())
            .targetId(DOC_ID)
            .operationId("op-1")
            .revision(4L)
            .changedBlockIds(List.of("blk-1"))
            .build();
    ProposalSummary appliedEdit =
        ProposalSummary.builder()
            .id("prop-edit")
            .taskId(TASK)
            .kind(ProposalKind.DOCUMENT_EDIT.getCode())
            .status(ProposalStatus.APPLIED.getCode())
            .targetId(DOC_ID)
            .goalRevision(1L)
            .receipt(receipt)
            .build();
    when(approvals.listForTask(OWNER, TASK)).thenReturn(List.of(appliedEdit));
    stubDocumentSnapshot(DOC_ID, "架构方案", 4L, "编辑后的最新正文");
    when(materialStore.saveMaterial(eq(lease), any()))
        .thenAnswer(inv -> inv.getArgument(1, MaterialContent.class));

    String resolved = resolver.liveResolver(lease).apply("d3");

    assertThat(resolved).isNotBlank();
    verify(materialStore, times(1)).saveMaterial(eq(lease), any());
    verify(materialStore, times(1)).recordRead(eq(lease), eq(resolved), eq(0), anyInt());
  }

  @Test
  void rejectsUnreadAttachedDocumentWithoutFabricatingReadEvidence() {
    DocumentRef docRef = new DocumentRef(DOC_ID, 1L);
    when(conversations.findReferenceByHandle(OWNER, CONV, "d1"))
        .thenReturn(Optional.of(new IndexedWorkRef("row-d1", "d1", summary(docRef, "未读附件", "r1"))));
    MaterialContent preFrozenUnread =
        new MaterialContent(
            MaterialView.builder()
                .id(MAT_ID)
                .documentId(DOC_ID)
                .title("未读附件")
                .revision(1L)
                .characters(100)
                .readCharacters(0)
                .byteSize(100)
                .build(),
            "正文",
            null);
    when(materialStore.material(lease, DOC_ID, 1L)).thenReturn(Optional.of(preFrozenUnread));

    String resolved = resolver.liveResolver(lease).apply("d1");

    assertThat(resolved).isNull();
    verify(materialStore, never()).saveMaterial(any(), any());
    verify(materialStore, never()).recordRead(any(), any(), anyInt(), anyInt());
    verify(materialStore, never()).recordCrossTaskRead(any(), any(), anyInt());
  }

  @Test
  void reusesAlreadyReadTaskMaterialWithoutDuplicatingRows() {
    DocumentRef docRef = new DocumentRef(DOC_ID, 2L);
    when(conversations.findReferenceByHandle(OWNER, CONV, "d3"))
        .thenReturn(Optional.of(new IndexedWorkRef("row-d3", "d3", summary(docRef, "已冻文档", "r2"))));
    MaterialContent existing =
        new MaterialContent(
            MaterialView.builder()
                .id(MAT_ID)
                .documentId(DOC_ID)
                .title("已冻文档")
                .revision(2L)
                .characters(20)
                .readCharacters(20)
                .byteSize(20)
                .build(),
            "已冻内容",
            null);
    when(materialStore.material(lease, DOC_ID, 2L)).thenReturn(Optional.of(existing));
    when(materialStore.readMaterialIds(OWNER, TASK, 1L)).thenReturn(Set.of(MAT_ID));

    String resolved = resolver.liveResolver(lease).apply("d3");

    assertThat(resolved).isEqualTo(MAT_ID);
    verify(materialStore, never()).saveMaterial(any(), any());
    verify(materialStore, never()).recordRead(any(), any(), anyInt(), anyInt());
  }

  @Test
  void reusesCrossTaskConversationReadMaterialForCaptureHandle() {
    CaptureRef capRef = new CaptureRef(CAP_ID, 2L);
    when(conversations.findReferenceByHandle(OWNER, CONV, "c2"))
        .thenReturn(Optional.of(new IndexedWorkRef("row-c2", "c2", summary(capRef, "收集卡片", "r2"))));
    MaterialRef prevRef = new MaterialRef(PREV_TASK, MAT_ID, "sha-cap");
    when(materialStore.findConversationReadMaterial(
            OWNER, CONV, MaterialView.CAPTURE_PREFIX + CAP_ID, 2L))
        .thenReturn(Optional.of(new ConversationReadMaterial(prevRef, 2L, 88)));

    String resolved = resolver.liveResolver(lease).apply("c2");

    assertThat(resolved).isEqualTo(MAT_ID);
    verify(materialStore).recordCrossTaskRead(lease, prevRef, 88);
    verify(materialStore, never()).saveMaterial(any(), any());
  }

  @Test
  void rejectsUnreadCaptureAndAllNonCitableWorkRefHandles() {
    CaptureRef capRef = new CaptureRef(CAP_ID, 1L);
    when(conversations.findReferenceByHandle(OWNER, CONV, "c1"))
        .thenReturn(Optional.of(new IndexedWorkRef("row-c1", "c1", summary(capRef, "未读卡片", "r1"))));

    Function<String, String> live = resolver.liveResolver(lease);
    assertThat(live.apply("c1")).isNull();
    assertThat(live.apply("o1")).isNull();
    assertThat(live.apply("p2")).isNull();
    assertThat(live.apply("t3")).isNull();
    verifyNoInteractions(knowledge, captures);
  }

  @Test
  void truncatesOversizedReadDocumentToMaterialBudgetWhenLazilyFreezing() {
    DocumentRef docRef = new DocumentRef(DOC_ID, 5L);
    when(conversations.findReferenceByHandle(OWNER, CONV, "d5"))
        .thenReturn(Optional.of(new IndexedWorkRef("row-d5", "d5", summary(docRef, "超大文档", "r5"))));
    when(workingSets.documentReads(OWNER, CONV)).thenReturn(List.of(summary(docRef, "超大文档", "r5")));
    String hugeBody = "汉".repeat(30_000); // 90 KiB > 64 KiB
    stubDocumentSnapshot(DOC_ID, "超大文档", 5L, hugeBody);
    when(materialStore.saveMaterial(eq(lease), any()))
        .thenAnswer(inv -> inv.getArgument(1, MaterialContent.class));

    String resolved = resolver.liveResolver(lease).apply("d5");

    assertThat(resolved).isNotBlank();
    ArgumentCaptor<MaterialContent> captor = ArgumentCaptor.forClass(MaterialContent.class);
    verify(materialStore).saveMaterial(eq(lease), captor.capture());
    MaterialContent saved = captor.getValue();
    assertThat(saved.body().getBytes(StandardCharsets.UTF_8).length).isLessThanOrEqualTo(65_536);
    assertThat(saved.metadata().characters()).isPositive();
  }

  @Test
  void liveInlineRefResolverExpandsOutputDocCaptureAndRefreshesNewlyPublishedHandle() {
    OutputRef outRef = new OutputRef(TASK, "out-3", 1, "sha-3", "outputs/report.html");
    DocumentRef docRef = new DocumentRef(DOC_ID, 2L);
    CaptureRef capRef = new CaptureRef(CAP_ID, 1L);
    when(conversations.findReferenceByHandle(OWNER, CONV, "d2"))
        .thenReturn(Optional.of(new IndexedWorkRef("row-d2", "d2", summary(docRef, "方案", "r2"))));
    when(conversations.findReferenceByHandle(OWNER, CONV, "c1"))
        .thenReturn(Optional.of(new IndexedWorkRef("row-c1", "c1", summary(capRef, "卡片", "r1"))));
    // 模拟本轮刚开始时 o3 尚未发布，随后调用 publish_output 才登记 o3。
    when(conversations.findReferenceByHandle(OWNER, CONV, "o3"))
        .thenReturn(Optional.empty())
        .thenReturn(
            Optional.of(new IndexedWorkRef("row-o3", "o3", summary(outRef, "report.html", "v1"))));

    Function<String, String> liveRef = resolver.liveInlineRefResolver(lease);

    assertThat(liveRef.apply("o3")).isNull();
    assertThat(liveRef.apply("O3")).isEqualTo("output:" + TASK + "/out-3");
    assertThat(liveRef.apply("d2")).isEqualTo("doc:" + DOC_ID);
    assertThat(liveRef.apply("C1")).isEqualTo("capture:" + CAP_ID);
    assertThat(liveRef.apply("m1")).isNull();
    assertThat(liveRef.apply("p2")).isNull();
    assertThat(liveRef.apply("t4")).isNull();
    verify(conversations, never()).findReferenceByHandle(OWNER, CONV, "m1");
    verify(conversations, never()).findReferenceByHandle(OWNER, CONV, "p2");
    verify(conversations, never()).findReferenceByHandle(OWNER, CONV, "t4");
  }

  @Test
  void liveInlineRefResolverFallsBackToVisibleRefsAndRejectsTypeMismatch() {
    OutputRef outRef = new OutputRef(PREV_TASK, "out-1", 1, "sha-1", "outputs/summary.html");
    DocumentRef wrongRef = new DocumentRef(DOC_ID, 1L);
    VisibleWorkRef validOutput =
        VisibleWorkRef.builder()
            .handle("o1")
            .ref(outRef)
            .title("summary.html")
            .versionLabel("v1")
            .sourceTaskId(PREV_TASK)
            .goalRevision(1L)
            .touchedAt(Instant.EPOCH)
            .build();
    VisibleWorkRef mismatchedOutput =
        VisibleWorkRef.builder()
            .handle("o2")
            .ref(wrongRef)
            .title("错误类型")
            .versionLabel("r1")
            .sourceTaskId(PREV_TASK)
            .goalRevision(1L)
            .touchedAt(Instant.EPOCH)
            .build();
    when(conversations.findReferenceByHandle(eq(OWNER), eq(CONV), any()))
        .thenReturn(Optional.empty());

    Function<String, String> liveRef =
        resolver.liveInlineRefResolver(lease, List.of(validOutput, mismatchedOutput));

    assertThat(liveRef.apply("o1")).isEqualTo("output:" + PREV_TASK + "/out-1");
    assertThat(liveRef.apply("o2")).isNull();
    assertThat(liveRef.apply("o99")).isNull();
  }

  private void stubDocumentSnapshot(String docId, String title, long revision, String markdown) {
    DocumentContent content =
        new DocumentContent(
            4, new DocNode(List.of(new ParagraphNode("p1", List.of(new TextNode("文档正文", null))))));
    KnowledgeApi.DocumentSnapshot snapshot =
        KnowledgeApi.DocumentSnapshot.builder()
            .id(docId)
            .title(title)
            .content(content)
            .revision(revision)
            .updatedAt(Instant.EPOCH)
            .tags(List.of())
            .build();
    when(knowledge.readRevision(OWNER, docId, snapshot.revision()))
        .thenReturn(
            new KnowledgeApi.DocumentRevisionSnapshot(
                snapshot.id(), snapshot.title(), snapshot.content(), snapshot.revision()));
    when(knowledge.renderMarkdown(content))
        .thenReturn(new KnowledgeApi.MarkdownText(markdown, List.of()));
  }

  private static WorkRefSummary summary(
      com.donts.backend.agent.domain.task.model.WorkRef ref, String title, String version) {
    return WorkRefSummary.builder()
        .ref(ref)
        .title(title)
        .versionLabel(version)
        .sourceTaskId(TASK)
        .goalRevision(1L)
        .touchedAt(Instant.EPOCH)
        .build();
  }
}
