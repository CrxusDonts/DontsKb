package com.donts.backend.agent.v2;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalDetail;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.ConversationContextSnapshot;
import com.donts.backend.agent.application.conversation.dto.FrozenConversationContext;
import com.donts.backend.agent.application.conversation.dto.IndexedWorkRef;
import com.donts.backend.agent.application.conversation.dto.OpenReferenceResult;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.conversation.port.SearchHandleIndex;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputPage;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryKind;
import com.donts.backend.agent.domain.task.model.DeliveryStatus;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.agent.domain.task.model.TaskRef;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedReadRefTool;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedSearchTool;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class OpenReferenceTest {
  /** 测试主账号标识。 */
  private static final String OWNER_ID = "owner-1";

  /** 测试其他账号标识（用于归属隔离校验）。 */
  private static final String FOREIGN_OWNER_ID = "owner-foreign";

  /** 测试会话标识。 */
  private static final String CONVERSATION_ID = "conv-1";

  /** 测试当前任务标识。 */
  private static final String CURRENT_TASK_ID = "00000000-0000-0000-0000-000000000301";

  /** 测试来源历史任务标识。 */
  private static final String SOURCE_TASK_ID = "00000000-0000-0000-0000-000000000302";

  /** 测试跨会话任务标识。 */
  private static final String OTHER_CONV_TASK_ID = "00000000-0000-0000-0000-000000000399";

  /** 测试文档原始 UUID。 */
  private static final String DOC_UUID = "11111111-1111-4111-8111-111111111111";

  /** 测试材料原始 UUID。 */
  private static final String MATERIAL_UUID = "22222222-2222-4222-8222-222222222222";

  /** 测试收集卡片原始 UUID。 */
  private static final String CAPTURE_UUID = "33333333-3333-4333-8333-333333333333";

  /** 测试工作区产物标识。 */
  private static final String OUTPUT_ID = "out-1";

  /** 测试提案标识。 */
  private static final String PROPOSAL_ID = "prop-1";

  /** 测试过期提案标识。 */
  private static final String EXPIRED_PROPOSAL_ID = "prop-expired";

  /** 测试句柄：材料一。 */
  private static final String HANDLE_M1 = "m1";

  /** 测试句柄：文档一。 */
  private static final String HANDLE_D1 = "d1";

  /** 测试句柄：产物一。 */
  private static final String HANDLE_O1 = "o1";

  /** 测试句柄：提案一。 */
  private static final String HANDLE_P1 = "p1";

  /** 测试修订标签 r1。 */
  private static final String REV_ONE = "r1";

  /** 测试修订标签 r2。 */
  private static final String REV_TWO = "r2";

  /** 测试修订标签 r3。 */
  private static final String REV_THREE = "r3";

  /** 测试版本标签 v1。 */
  private static final String VER_ONE = "v1";

  /** 测试文档标题。 */
  private static final String DOC_TITLE = "架构笔记";

  /** 测试收集卡片标题。 */
  private static final String CAPTURE_TITLE = "灵感摘录";

  /** 测试产物文件名。 */
  private static final String Q4_FILE = "q4.md";

  /** 测试历史旧报告文件名。 */
  private static final String OLD_REPORT_FILE = "report-old.md";

  /** 测试提案标题。 */
  private static final String PROPOSAL_TITLE = "修改引言";

  /** 测试工作集冻结存储模拟对象。 */
  private ConversationWorkingSetStore workingSets;

  /** 测试会话存储模拟对象。 */
  private ConversationStore conversations;

  /** 测试材料存储模拟对象。 */
  private TaskMaterialStore taskMaterials;

  /** 测试知识材料格式化模拟对象。 */
  private KnowledgeMaterials knowledgeMaterials;

  /** 测试文档阅读记录模拟对象。 */
  private ConversationDocumentReads documentReads;

  /** 测试知识库 API 模拟对象。 */
  private KnowledgeApi knowledge;

  /** 测试收集模块 API 模拟对象。 */
  private CaptureAgentApi captures;

  /** 测试工作区产物服务模拟对象。 */
  private WorkspaceOutputs workspaceOutputs;

  /** 测试审批服务模拟对象。 */
  private ApprovalService approvals;

  /** 测试任务存储模拟对象。 */
  private TaskStore tasks;

  /** 被测统一引用打开服务。 */
  private OpenReference openReference;

  /** 测试默认运行租约。 */
  private RunLease lease;

  @BeforeEach
  @SuppressWarnings("unchecked")
  void setUp() {
    workingSets = mock(ConversationWorkingSetStore.class);
    conversations = mock(ConversationStore.class);
    taskMaterials = mock(TaskMaterialStore.class);
    documentReads = mock(ConversationDocumentReads.class);
    knowledge = mock(KnowledgeApi.class);
    captures = mock(CaptureAgentApi.class);
    workspaceOutputs = mock(WorkspaceOutputs.class);
    approvals = mock(ApprovalService.class);
    tasks = mock(TaskStore.class);

    ObjectProvider<AssetApi> assetProvider = mock(ObjectProvider.class);
    ObjectProvider<TaskMaterialStore> materialStoreProvider = mock(ObjectProvider.class);
    when(materialStoreProvider.getIfAvailable()).thenReturn(taskMaterials);
    MaterialContentReader materialReader =
        new MaterialContentReader(assetProvider, materialStoreProvider);
    knowledgeMaterials =
        new KnowledgeMaterials(knowledge, captures, materialReader, taskMaterials, null, null);

    openReference =
        new OpenReference(
            workingSets,
            conversations,
            materialReader,
            knowledgeMaterials,
            documentReads,
            knowledge,
            workspaceOutputs,
            approvals,
            tasks);
    lease =
        RunLease.builder()
            .runId("run-1")
            .taskId(CURRENT_TASK_ID)
            .conversationId(CONVERSATION_ID)
            .ownerId(OWNER_ID)
            .sessionDigest("digest-1")
            .fencing(1L)
            .goalRevision(1L)
            .build();
  }

  @Test
  @SuppressWarnings("unchecked")
  void searchAndReadRejectMixedModesAndInvalidPageSizesBeforeDispatch() {
    var search =
        new UnifiedSearchTool(
                mock(KnowledgeSearchApi.class),
                mock(ObjectProvider.class),
                openReference,
                mock(SearchHandleIndex.class))
            .inputSchema(false);
    var open =
        new UnifiedReadRefTool(
                openReference, knowledgeMaterials, taskMaterials, mock(ConversationStore.class))
            .inputSchema(false);
    assertThat(search.jsonSchema().get("required")).isEqualTo(List.of("query"));
    assertThatThrownBy(() -> search.decode(Map.of("scope", "references")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> search.decode(Map.of("query", " ")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(search.decode(Map.of("scope", "references", "query", "文章")).limit()).isEqualTo(10);
    assertThat(open.decode(Map.of("handle", HANDLE_M1)).offset()).isZero();
    assertThatThrownBy(() -> search.decode(Map.of("offset", 1)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () -> search.decode(Map.of("scope", "references", "query", "文章", "limit", 21)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> open.decode(Map.of("query", "文章")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> open.decode(Map.of("handle", HANDLE_M1, "captureId", CAPTURE_UUID)))
        .isInstanceOf(IllegalArgumentException.class);
    for (Object invalidSize : List.of(1, 2, 3, 1.5, Long.MAX_VALUE, "2")) {
      assertThatThrownBy(() -> open.decode(Map.of("handle", HANDLE_M1, "limit", invalidSize)))
          .isInstanceOf(IllegalArgumentException.class);
    }
  }

  @Test
  void openMaterialRefDispatchesAndRecordsCrossTaskAndSameTaskProvenance() {
    String body = "跨任务冻结调研正文内容";
    String sha = ContentDigests.sha256(body);
    MaterialRef crossTaskRef = new MaterialRef(SOURCE_TASK_ID, MATERIAL_UUID, sha);
    MaterialRef sameTaskRef = new MaterialRef(CURRENT_TASK_ID, MATERIAL_UUID, sha);
    stubFrozenRefs(
        List.of(
            visible(HANDLE_M1, crossTaskRef, "历史调研材料", REV_TWO),
            visible("m2", sameTaskRef, "当前任务材料", REV_ONE)));

    MaterialView view =
        MaterialView.builder()
            .id(MATERIAL_UUID)
            .documentId(DOC_UUID)
            .title("历史调研材料")
            .revision(2L)
            .sha256(sha)
            .characters(body.length())
            .readCharacters(0)
            .byteSize(body.getBytes(StandardCharsets.UTF_8).length)
            .build();
    MaterialContent stored = new MaterialContent(view, body, null);
    when(taskMaterials.readMaterialByRef(OWNER_ID, crossTaskRef)).thenReturn(stored);
    when(taskMaterials.readMaterialByRef(OWNER_ID, sameTaskRef)).thenReturn(stored);

    assertThatThrownBy(() -> openReference.open(lease, HANDLE_M1, 0, 1))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> openReference.open(lease, HANDLE_M1, Integer.MAX_VALUE, 4))
        .isInstanceOf(BusinessException.class);
    OpenReferenceResult crossResult = openReference.open(lease, HANDLE_M1, 0, 15);
    assertThat(crossResult.handle()).isEqualTo(HANDLE_M1);
    assertThat(crossResult.ref()).isEqualTo(crossTaskRef);
    assertThat(crossResult.status()).isEqualTo("frozen");
    assertThat(crossResult.versionLabel()).isEqualTo(REV_TWO);
    assertThat(crossResult.content()).isEqualTo(body.substring(0, 5));
    assertThat(crossResult.nextOffset()).isEqualTo(5);
    assertThat(crossResult.hasMore()).isTrue();
    assertThat(crossResult.stale()).isFalse();
    verify(taskMaterials).recordCrossTaskRead(lease, crossTaskRef, 5);
    verify(taskMaterials, never()).recordRead(any(), anyString(), anyInt(), anyInt());

    OpenReferenceResult sameResult = openReference.open(lease, "m2", 0, 100);
    assertThat(sameResult.content()).isEqualTo(body);
    assertThat(sameResult.hasMore()).isFalse();
    verify(taskMaterials).recordRead(lease, MATERIAL_UUID, 0, body.length());
    assertThat(openReference.open(lease, "m2", body.length(), 100).content()).isEmpty();
    verify(taskMaterials, never()).recordRead(lease, MATERIAL_UUID, body.length(), body.length());
  }

  @Test
  void openDocumentRefReadsAndRecordsTheSelectedRevision() {
    DocumentRef currentRef = new DocumentRef(DOC_UUID, 0L);
    DocumentRef historicalRef = new DocumentRef(DOC_UUID, 2L);
    stubFrozenRefs(
        List.of(
            visible(HANDLE_D1, currentRef, DOC_TITLE, REV_THREE),
            visible("d2", historicalRef, "旧版架构笔记", REV_TWO)));

    DocumentContent docContent =
        new DocumentContent(
            4,
            new DocNode(
                List.of(new ParagraphNode(HANDLE_P1, List.of(new TextNode("文档正文", null))))));
    var snapshot = new KnowledgeApi.DocumentRevisionSnapshot(DOC_UUID, DOC_TITLE, docContent, 3L);
    when(knowledge.readRevision(OWNER_ID, DOC_UUID, 0L)).thenReturn(snapshot);
    when(knowledge.renderMarkdown(docContent))
        .thenReturn(new KnowledgeApi.MarkdownText("# 架构笔记\n\n最新内容", List.of()));

    OpenReferenceResult current = openReference.open(lease, HANDLE_D1, 0, 500);
    assertThat(current.stale()).isFalse();
    assertThat(current.status()).isEqualTo("current");
    assertThat(current.versionLabel()).isEqualTo(REV_THREE);
    assertThat(current.diagnostic()).isNull();
    assertThat(current.content()).contains("最新内容");
    verify(documentReads).record(lease, DOC_UUID, DOC_TITLE, 3L);

    var historical = new KnowledgeApi.DocumentRevisionSnapshot(DOC_UUID, "旧版架构笔记", docContent, 2L);
    when(knowledge.readRevision(OWNER_ID, DOC_UUID, 2L)).thenReturn(historical);
    OpenReferenceResult opened = openReference.open(lease, "d2", 0, 500);
    assertThat(opened.stale()).isFalse();
    assertThat(opened.status()).isEqualTo("frozen");
    assertThat(opened.versionLabel()).isEqualTo(REV_TWO);
    assertThat(opened.ref()).isEqualTo(historicalRef);
    verify(documentReads).record(lease, DOC_UUID, "旧版架构笔记", 2L);
    org.mockito.Mockito.clearInvocations(documentReads);
    assertThatThrownBy(() -> openReference.open(lease, "d2", 9999, 500))
        .isInstanceOf(BusinessException.class);
    assertThat(openReference.open(lease, "d2", opened.content().length(), 500).content()).isEmpty();
    assertThat(
            openReference
                .openCurrentDocument(lease, DOC_UUID, current.content().length(), 500)
                .content())
        .isEmpty();
    when(knowledge.renderMarkdown(docContent))
        .thenReturn(new KnowledgeApi.MarkdownText("  版本😀", List.of()));
    OpenReferenceResult blank = openReference.open(lease, HANDLE_D1, 0, 4);
    assertThat(blank.content()).isEqualTo("  ");
    assertThat(blank.nextOffset()).isEqualTo(2);
    org.mockito.Mockito.verifyNoInteractions(documentReads);
    OpenReferenceResult text = openReference.open(lease, HANDLE_D1, blank.nextOffset(), 6);
    assertThat(text.content()).isEqualTo("版本");
    assertThat(openReference.open(lease, HANDLE_D1, text.nextOffset(), 4).content())
        .isEqualTo("😀");
    when(knowledge.renderMarkdown(docContent))
        .thenReturn(new KnowledgeApi.MarkdownText("# 架构笔记\n\n最新内容", List.of()));
    when(documentReads.record(lease, DOC_UUID, DOC_TITLE, 3L)).thenReturn(HANDLE_D1);
    assertThat(openReference.openCurrentDocument(lease, DOC_UUID, 0, 500)).isEqualTo(current);
  }

  @Test
  void openCaptureRefDispatchesAndDetectsRevisionUpdate() {
    CaptureRef ref = new CaptureRef(CAPTURE_UUID, 1L);
    var currentRef = new CaptureRef(CAPTURE_UUID, 4L);
    stubFrozenRefs(
        List.of(
            visible("c1", ref, CAPTURE_TITLE, REV_ONE),
            visible("c2", currentRef, CAPTURE_TITLE, "r4")));

    CaptureAgentApi.Snapshot latest =
        CaptureAgentApi.Snapshot.builder()
            .id(CAPTURE_UUID)
            .title(CAPTURE_TITLE)
            .text("正文")
            .revision(4L)
            .kind("note")
            .tags(List.of())
            .entries(List.of())
            .build();
    when(captures.read(OWNER_ID, CAPTURE_UUID)).thenReturn(latest);

    OpenReferenceResult result = openReference.open(lease, "c1", 0, 100);
    assertThat(result.ref()).isEqualTo(ref);
    assertThat(result.versionLabel()).isEqualTo(REV_ONE);
    assertThat(result.status()).isEqualTo("unavailable");
    assertThat(result.stale()).isTrue();
    assertThat(result.content()).isEmpty();
    assertThat(result.diagnostic()).contains("已更新");
    verify(captures).read(OWNER_ID, CAPTURE_UUID);

    OpenReferenceResult opened = openReference.open(lease, "c2", 0, 100);
    assertThat(opened.ref()).isEqualTo(currentRef);
    assertThat(opened.versionLabel()).isEqualTo("r4");
    assertThat(opened.content()).isEqualTo("正文");
  }

  @Test
  void openCaptureRefPersistsFrozenMaterialAndReadEvidence() {
    CaptureRef currentRef = new CaptureRef(CAPTURE_UUID, 4L);
    stubFrozenRefs(List.of(visible("c2", currentRef, CAPTURE_TITLE, "r4")));
    CaptureAgentApi.Snapshot latest =
        CaptureAgentApi.Snapshot.builder()
            .id(CAPTURE_UUID)
            .title(CAPTURE_TITLE)
            .text("正文")
            .revision(4L)
            .kind("note")
            .tags(List.of())
            .entries(List.of())
            .build();
    when(captures.read(OWNER_ID, CAPTURE_UUID)).thenReturn(latest);
    when(taskMaterials.saveMaterial(eq(lease), any()))
        .thenAnswer(inv -> inv.getArgument(1, MaterialContent.class));

    OpenReferenceResult recorded = openReference.open(lease, "c2", 0, 100);
    assertThat(recorded.content()).isEqualTo("正文");
    verify(taskMaterials).saveMaterial(eq(lease), any());
    verify(taskMaterials).recordRead(eq(lease), anyString(), eq(0), eq(2));
  }

  @Test
  void openOutputRefDispatchesToWorkspaceOutputs() {
    OutputRef ref = new OutputRef(SOURCE_TASK_ID, OUTPUT_ID, 2, "sha-out", "reports/" + Q4_FILE);
    stubFrozenRefs(List.of(visible(HANDLE_O1, ref, Q4_FILE, "v2")));

    WorkspaceOutputView outputView =
        WorkspaceOutputView.builder()
            .id(OUTPUT_ID)
            .relativePath("reports/" + Q4_FILE)
            .workspacePath("/workspace/reports/" + Q4_FILE)
            .fileName(Q4_FILE)
            .role(WorkspaceOutputs.ROLE_OUTPUT)
            .contentType("text/markdown")
            .size(64L)
            .sha256("sha-out")
            .assetId("asset-out")
            .sourceKind(WorkspaceOutputs.SOURCE_EXPLICIT)
            .version(2)
            .createdAt(Instant.EPOCH)
            .updatedAt(Instant.EPOCH)
            .build();
    WorkspaceOutputPage page =
        WorkspaceOutputPage.builder()
            .output(outputView)
            .content("## Q4 总结")
            .offset(0)
            .nextOffset(7)
            .hasMore(false)
            .binary(false)
            .diagnostic(null)
            .build();
    when(workspaceOutputs.readContent(OWNER_ID, ref, 0, 500)).thenReturn(page);

    OpenReferenceResult result = openReference.open(lease, HANDLE_O1, 0, 500);
    assertThat(result.handle()).isEqualTo(HANDLE_O1);
    assertThat(result.ref()).isEqualTo(ref);
    assertThat(result.title()).isEqualTo(Q4_FILE);
    assertThat(result.versionLabel()).isEqualTo("v2");
    assertThat(result.status()).isEqualTo(WorkspaceOutputs.ROLE_OUTPUT);
    assertThat(result.content()).isEqualTo("## Q4 总结");
    assertThat(result.stale()).isFalse();
  }

  @Test
  void openProposalRefFormatsReadOnlySummaryAndMarksExpiredStale() {
    ProposalRef pendingRef =
        new ProposalRef(PROPOSAL_ID, ProposalKind.DOCUMENT_EDIT.getCode(), DOC_UUID);
    ProposalRef expiredRef =
        new ProposalRef(EXPIRED_PROPOSAL_ID, ProposalKind.DOCUMENT_EDIT.getCode(), DOC_UUID);
    stubFrozenRefs(
        List.of(
            visible(HANDLE_P1, pendingRef, PROPOSAL_TITLE, REV_ONE),
            visible("p2", expiredRef, "过期修改", REV_ONE)));

    ProposalSummary pendingSummary =
        ProposalSummary.builder()
            .id(PROPOSAL_ID)
            .taskId(SOURCE_TASK_ID)
            .kind(ProposalKind.DOCUMENT_EDIT.getCode())
            .targetId(DOC_UUID)
            .baseRevision(2L)
            .goalRevision(1L)
            .summary(PROPOSAL_TITLE)
            .digest("dig-1")
            .status(ProposalStatus.PENDING.getCode())
            .receipt(
                OperationReceipt.builder()
                    .action("document_edit")
                    .targetId(DOC_UUID)
                    .operationId("op-1")
                    .revision(3L)
                    .resultHash("hash")
                    .changedBlockIds(List.of("b1"))
                    .build())
            .build();
    when(approvals.detail(OWNER_ID, PROPOSAL_ID))
        .thenReturn(
            ProposalDetail.builder().proposal(pendingSummary).afterMarkdown("更新后预览").build());

    OpenReferenceResult pendingResult = openReference.open(lease, HANDLE_P1, 0, 2000);
    assertThat(pendingResult.stale()).isFalse();
    assertThat(pendingResult.status()).isEqualTo(ProposalStatus.PENDING.getCode());
    assertThat(pendingResult.content())
        .contains(PROPOSAL_TITLE)
        .contains("更新后预览")
        .contains("助手不可代为批准");

    ProposalSummary expiredSummary =
        pendingSummary.toBuilder()
            .id(EXPIRED_PROPOSAL_ID)
            .status(ProposalStatus.EXPIRED.getCode())
            .build();
    when(approvals.detail(OWNER_ID, EXPIRED_PROPOSAL_ID))
        .thenReturn(ProposalDetail.builder().proposal(expiredSummary).build());

    OpenReferenceResult expiredResult = openReference.open(lease, "p2", 0, 2000);
    assertThat(expiredResult.stale()).isTrue();
    assertThat(expiredResult.status()).isEqualTo(ProposalStatus.EXPIRED.getCode());
    assertThat(expiredResult.diagnostic()).isNotNull();
  }

  @Test
  void openTaskRefFormatsDeliveriesDetectsDriftAndEnforcesConversationBoundary() {
    TaskRef sameConvRef = new TaskRef(SOURCE_TASK_ID, 1L);
    TaskRef foreignConvTaskRef = new TaskRef(OTHER_CONV_TASK_ID, 1L);
    stubFrozenRefs(
        List.of(
            visible("t1", sameConvRef, "历史调研任务", REV_ONE),
            visible("t2", foreignConvTaskRef, "跨会话任务", REV_ONE)));

    DeliveryItem item =
        DeliveryItem.builder()
            .deliveryId("d-ans")
            .kind(DeliveryKind.ANSWER.getCode())
            .label("回复用户")
            .required(true)
            .status(DeliveryStatus.DELIVERED.getCode())
            .build();
    TaskView historicalTask =
        TaskView.builder()
            .id(SOURCE_TASK_ID)
            .conversationId(CONVERSATION_ID)
            .goal("调研索引方案")
            .goalRevision(2L)
            .status(TaskStatus.COMPLETED.getCode())
            .answer("已完成对比结论")
            .deliveries(List.of(item))
            .build();
    when(tasks.findView(OWNER_ID, SOURCE_TASK_ID)).thenReturn(Optional.of(historicalTask));

    OpenReferenceResult taskResult = openReference.open(lease, "t1", 0, 2000);
    assertThat(taskResult.stale()).isTrue();
    assertThat(taskResult.versionLabel()).isEqualTo(REV_TWO);
    assertThat(taskResult.status()).isEqualTo(TaskStatus.COMPLETED.getCode());
    assertThat(taskResult.content()).contains("调研索引方案").contains("已完成对比结论").contains("回复用户");

    TaskView otherConvTask =
        TaskView.builder()
            .id(OTHER_CONV_TASK_ID)
            .conversationId("conv-other")
            .goal("其他会话")
            .goalRevision(1L)
            .status(TaskStatus.COMPLETED.getCode())
            .build();
    when(tasks.findView(OWNER_ID, OTHER_CONV_TASK_ID)).thenReturn(Optional.of(otherConvTask));

    OpenReferenceResult blockedCrossConv = openReference.open(lease, "t2", 0, 2000);
    assertThat(blockedCrossConv.status()).isEqualTo("unavailable");
    assertThat(blockedCrossConv.stale()).isTrue();
    assertThat(blockedCrossConv.content()).isEmpty();
  }

  @Test
  void openRejectsRawUuidBypassAndEnforcesOwnerIsolation() {
    DocumentRef docRef = new DocumentRef(DOC_UUID, 1L);
    stubFrozenRefs(List.of(visible(HANDLE_D1, docRef, "机密文档", REV_ONE)));

    // 传入真实的原始 UUID 字符串不能绕过句柄映射。
    assertThatThrownBy(() -> openReference.open(lease, DOC_UUID, 0, 500))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    verifyNoInteractions(knowledge);

    // 其他账号尝试访问同会话句柄时在冻结集与会话引用层被拒绝。
    RunLease foreignLease = lease.toBuilder().ownerId(FOREIGN_OWNER_ID).build();
    when(workingSets.frozen(FOREIGN_OWNER_ID, CURRENT_TASK_ID, 1L)).thenReturn(Optional.empty());
    assertThatThrownBy(() -> openReference.open(foreignLease, HANDLE_D1, 0, 500))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));

    // 即使冻结集存在映射，下游知识模块拒绝非归属账号时也不能泄露任何内容。
    when(workingSets.frozen(FOREIGN_OWNER_ID, CURRENT_TASK_ID, 1L))
        .thenReturn(
            Optional.of(
                new FrozenConversationContext(
                    new HistoryWindow(List.of(), 0),
                    ConversationContextSnapshot.builder()
                        .refs(List.of(visible(HANDLE_D1, docRef, "机密文档", REV_ONE)))
                        .build())));
    when(knowledge.readRevision(FOREIGN_OWNER_ID, DOC_UUID, 1L))
        .thenThrow(new BusinessException(ErrorCode.NOT_FOUND));

    OpenReferenceResult denied = openReference.open(foreignLease, HANDLE_D1, 0, 500);
    assertThat(denied.status()).isEqualTo("unavailable");
    assertThat(denied.stale()).isTrue();
    assertThat(denied.content()).isEmpty();
  }

  @Test
  void searchFiltersByQueryTypeAndLimitAndMintsOpenableHistoricalHandles() {
    OutputRef frozenOutput = new OutputRef(SOURCE_TASK_ID, OUTPUT_ID, 1, "sha-1", "report-a.md");
    OutputRef olderOutput = new OutputRef(SOURCE_TASK_ID, "out-old", 1, "sha-old", OLD_REPORT_FILE);
    stubFrozenRefs(List.of(visible(HANDLE_O1, frozenOutput, "季度报告A", VER_ONE)));

    WorkRefSummary frozenSummary = summary(frozenOutput, "季度报告A", VER_ONE);
    WorkRefSummary olderSummary = summary(olderOutput, "年度旧报告", VER_ONE);
    String olderIndexId = "30000000-0000-0000-0000-000000000004";
    when(conversations.listIndexedReferences(
            OWNER_ID, CONVERSATION_ID, "报告", WorkRefType.OUTPUT, 5))
        .thenReturn(
            List.of(
                new IndexedWorkRef("unused-frozen-id", HANDLE_O1, frozenSummary),
                new IndexedWorkRef(olderIndexId, "o2", olderSummary)));
    when(conversations.findReferenceByHandle(OWNER_ID, CONVERSATION_ID, "o2"))
        .thenReturn(Optional.of(new IndexedWorkRef(olderIndexId, "o2", olderSummary)));
    when(conversations.findIndexedReference(OWNER_ID, CONVERSATION_ID, olderIndexId))
        .thenReturn(Optional.of(olderSummary));

    List<VisibleWorkRef> results = openReference.search(lease, "报告", WorkRefType.OUTPUT, 5);
    assertThat(results).hasSize(2);
    assertThat(results.get(0).handle()).isEqualTo(HANDLE_O1);
    assertThat(results.get(1).handle()).isEqualTo("o2");

    WorkspaceOutputView oldView =
        WorkspaceOutputView.builder()
            .id("out-old")
            .relativePath(OLD_REPORT_FILE)
            .workspacePath("/workspace/" + OLD_REPORT_FILE)
            .fileName(OLD_REPORT_FILE)
            .role(WorkspaceOutputs.ROLE_OUTPUT)
            .contentType("text/markdown")
            .size(16L)
            .sha256("sha-old")
            .assetId("asset-old")
            .sourceKind(WorkspaceOutputs.SOURCE_EXPLICIT)
            .version(1)
            .createdAt(Instant.EPOCH)
            .updatedAt(Instant.EPOCH)
            .build();
    when(workspaceOutputs.readContent(OWNER_ID, olderOutput, 0, 100))
        .thenReturn(
            WorkspaceOutputPage.builder()
                .output(oldView)
                .content("旧报告正文")
                .offset(0)
                .nextOffset(5)
                .hasMore(false)
                .binary(false)
                .build());

    OpenReferenceResult openedHistorical =
        openReference.open(lease, results.get(1).handle(), 0, 100);
    assertThat(openedHistorical.content()).isEqualTo("旧报告正文");
    assertThat(openedHistorical.ref()).isEqualTo(olderOutput);

    // 校验 search 上下界收敛：limit<=0 回退 10，limit>20 截断为 20。
    when(conversations.listIndexedReferences(OWNER_ID, CONVERSATION_ID, null, null, 10))
        .thenReturn(List.of());
    when(conversations.listIndexedReferences(OWNER_ID, CONVERSATION_ID, null, null, 20))
        .thenReturn(List.of());
    openReference.search(lease, null, null, 0);
    openReference.search(lease, null, null, 99);
    verify(conversations)
        .listIndexedReferences(eq(OWNER_ID), eq(CONVERSATION_ID), eq(null), eq(null), eq(10));
    verify(conversations)
        .listIndexedReferences(eq(OWNER_ID), eq(CONVERSATION_ID), eq(null), eq(null), eq(20));
  }

  private void stubFrozenRefs(List<VisibleWorkRef> refs) {
    FrozenConversationContext context =
        new FrozenConversationContext(
            new HistoryWindow(List.of(), 0),
            ConversationContextSnapshot.builder().refs(refs).omitted(0).build());
    when(workingSets.frozen(OWNER_ID, CURRENT_TASK_ID, 1L)).thenReturn(Optional.of(context));
  }

  private static VisibleWorkRef visible(String handle, WorkRef ref, String title, String version) {
    return VisibleWorkRef.builder()
        .handle(handle)
        .ref(ref)
        .title(title)
        .versionLabel(version)
        .sourceTaskId(SOURCE_TASK_ID)
        .goalRevision(1L)
        .touchedAt(Instant.EPOCH)
        .build();
  }

  private static WorkRefSummary summary(WorkRef ref, String title, String version) {
    return WorkRefSummary.builder()
        .ref(ref)
        .title(title)
        .versionLabel(version)
        .sourceTaskId(SOURCE_TASK_ID)
        .goalRevision(1L)
        .touchedAt(Instant.EPOCH)
        .build();
  }
}
