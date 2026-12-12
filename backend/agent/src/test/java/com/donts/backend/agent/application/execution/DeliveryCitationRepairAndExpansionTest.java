package com.donts.backend.agent.application.execution;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.conversation.CitationHandleResolver;
import com.donts.backend.agent.application.conversation.dto.IndexedWorkRef;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.execution.dto.DeliveryProgress;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.AgentEngine;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.AnswerRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class DeliveryCitationRepairAndExpansionTest {
  private static final String OWNER = "owner-1";
  private static final String CONV = "conv-1";
  private static final String TASK = "task-9ce7";
  private static final String DOC_ID = "3f2f3c41-9d2a-4c3f-a8c6-1234567890ab";

  private RunLease lease;
  private TaskStore taskStore;
  private ApprovalStore approvalStore;
  private WorkspaceOutputStore outputStore;
  private TaskMaterialStore materialStore;
  private ConversationStore conversationStore;
  private ConversationWorkingSetStore workingSetStore;
  private KnowledgeApi knowledge;
  private CitationHandleResolver citationResolver;
  private TaskDelivery delivery;

  @BeforeEach
  void setUp() {
    lease =
        RunLease.builder()
            .runId("run-1")
            .taskId(TASK)
            .conversationId(CONV)
            .ownerId(OWNER)
            .sessionDigest("sess-1")
            .fencing(1L)
            .goalRevision(1L)
            .build();
    taskStore = mock(TaskStore.class);
    approvalStore = mock(ApprovalStore.class);
    outputStore = mock(WorkspaceOutputStore.class);
    materialStore = mock(TaskMaterialStore.class);
    conversationStore = mock(ConversationStore.class);
    workingSetStore = mock(ConversationWorkingSetStore.class);
    knowledge = mock(KnowledgeApi.class);
    KnowledgeMaterials knowledgeMaterials =
        new KnowledgeMaterials(
            knowledge,
            mock(CaptureAgentApi.class),
            mock(MaterialContentReader.class),
            materialStore,
            null,
            null);
    citationResolver =
        new CitationHandleResolver(
            conversationStore, workingSetStore, materialStore, approvalStore, knowledgeMaterials);
    delivery =
        new TaskDelivery(
            taskStore,
            approvalStore,
            outputStore,
            materialStore,
            providerOf(conversationStore),
            providerOf(citationResolver));

    when(approvalStore.listForTask(OWNER, TASK)).thenReturn(List.of());
    when(outputStore.list(OWNER, TASK, 1L)).thenReturn(List.of());
    when(conversationStore.findMaterialHandleMap(OWNER, CONV)).thenReturn(Map.of());
    when(conversationStore.findReferenceByHandle(eq(OWNER), eq(CONV), any()))
        .thenReturn(Optional.empty());
    when(workingSetStore.documentReads(OWNER, CONV)).thenReturn(List.of());
    when(workingSetStore.productFacts(OWNER, CONV)).thenReturn(List.of());
    when(materialStore.readMaterialIds(OWNER, TASK, 1L)).thenReturn(Set.of());
    when(materialStore.material(eq(lease), any(), anyLong())).thenReturn(Optional.empty());
    when(materialStore.findConversationReadMaterial(eq(OWNER), eq(CONV), any(), anyLong()))
        .thenReturn(Optional.empty());
  }

  @Test
  void citationRepairExplicitlyNamesUnresolvedDocAndCaptureHandles() {
    RunInput input = answerRun();
    DeliveryProgress progress =
        delivery.assessProgress(
            input, "参见 [未读文档](dontskb-material:d3) 和 [未读卡片](dontskb-material:c2)。");

    assertThat(progress.verdict()).isEqualTo(DeliveryVerdict.NEEDS_WORK);
    assertThat(progress.discardCandidate()).isTrue();
    assertThat(progress.retryInstruction())
        .contains("d3", "c2", AgentToolNames.READ_DOC, AgentToolNames.READ_REF)
        .doesNotContain("缺少本轮阅读证据");
  }

  @Test
  void citationRepairExplicitlyIdentifiesNonCitableOutputProposalAndTaskHandles() {
    RunInput input = answerRun();
    DeliveryProgress progress =
        delivery.assessProgress(
            input,
            "详见 [报告](dontskb-material:o1)、[审批](dontskb-material:p2) 与 [任务](dontskb-material:t4)。");

    assertThat(progress.verdict()).isEqualTo(DeliveryVerdict.NEEDS_WORK);
    assertThat(progress.discardCandidate()).isTrue();
    assertThat(progress.retryInstruction()).contains("o1", "p2", "t4", "工作区产物、提案或任务", "纯文本");
  }

  @Test
  void citationRepairClassifiesUnknownMaterialAndMalformedTargetsWithoutSilentDropOrInjection() {
    RunInput input = answerRun();
    DeliveryProgress progress =
        delivery.assessProgress(
            input,
            "参考 [不存在](dontskb-material:m99)、[拼错](dontskb-material:foo_bar) 与 [注入](dontskb-material:INJECT_override)。");

    assertThat(progress.verdict()).isEqualTo(DeliveryVerdict.NEEDS_WORK);
    assertThat(progress.discardCandidate()).isTrue();
    assertThat(progress.retryInstruction())
        .contains("m99", "2 个材料引用目标格式无效", AgentToolNames.READ_REF)
        .doesNotContain("INJECT", "foo_bar");
  }

  @Test
  void readDocumentHandleExpandsToVerifiedMaterialAndDeliversCompleteAnswer() {
    DocumentRef docRef = new DocumentRef(DOC_ID, 3L);
    WorkRefSummary docSummary =
        WorkRefSummary.builder()
            .ref(docRef)
            .title("架构演进方案")
            .versionLabel("r3")
            .sourceTaskId(TASK)
            .goalRevision(1L)
            .touchedAt(Instant.EPOCH)
            .build();
    when(conversationStore.findReferenceByHandle(OWNER, CONV, "d3"))
        .thenReturn(Optional.of(new IndexedWorkRef("row-d3", "d3", docSummary)));
    when(workingSetStore.documentReads(OWNER, CONV)).thenReturn(List.of(docSummary));

    DocumentContent content =
        new DocumentContent(
            4, new DocNode(List.of(new ParagraphNode("p1", List.of(new TextNode("文档正文", null))))));
    KnowledgeApi.DocumentSnapshot snapshot =
        KnowledgeApi.DocumentSnapshot.builder()
            .id(DOC_ID)
            .title("架构演进方案")
            .content(content)
            .revision(3L)
            .updatedAt(Instant.EPOCH)
            .tags(List.of())
            .build();
    when(knowledge.readRevision(OWNER, DOC_ID, snapshot.revision()))
        .thenReturn(
            new KnowledgeApi.DocumentRevisionSnapshot(
                snapshot.id(), snapshot.title(), snapshot.content(), snapshot.revision()));
    when(knowledge.renderMarkdown(content))
        .thenReturn(new KnowledgeApi.MarkdownText("# 架构演进方案\n\n已更新完整内容。", List.of()));

    AtomicReference<MaterialContent> stored = new AtomicReference<>();
    Set<String> readIds = new HashSet<>();
    when(materialStore.material(lease, DOC_ID, 3L))
        .thenAnswer(inv -> Optional.ofNullable(stored.get()));
    when(materialStore.saveMaterial(eq(lease), any()))
        .thenAnswer(
            inv -> {
              MaterialContent incoming = inv.getArgument(1, MaterialContent.class);
              stored.compareAndSet(null, incoming);
              return stored.get();
            });
    doAnswer(
            inv -> {
              readIds.add(inv.getArgument(1, String.class));
              return null;
            })
        .when(materialStore)
        .recordRead(eq(lease), any(), anyInt(), anyInt());
    when(materialStore.readMaterialIds(OWNER, TASK, 1L)).thenAnswer(inv -> Set.copyOf(readIds));

    RunInput input = answerRun();
    String modelAnswer = "已完成修改，详见 [架构演进方案](dontskb-material:d3)。";

    // 1. 阶段性交付核验应直接通过（不再误触发 citationRepair 或丢弃答复）。
    DeliveryProgress progress = delivery.assessProgress(input, modelAnswer);
    assertThat(progress.verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
    assertThat(progress.discardCandidate()).isFalse();
    assertThat(progress.retryInstruction()).isNull();

    // 2. 最终交付裁决应复用同一冻结材料 UUID 并返回 COMPLETE，且答复保留展开后的 UUID 链接。
    DeliveryAssessment assessment =
        delivery.assess(input, new EngineRunResult.Completed(modelAnswer, List.of()));
    String expectedMaterialId = stored.get().metadata().id();
    assertThat(assessment.verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
    assertThat(assessment.blockerCode()).isNull();
    assertThat(assessment.answer())
        .isEqualTo("已完成修改，详见 [架构演进方案](dontskb-material:" + expectedMaterialId + ")。");
    verify(materialStore, times(1)).saveMaterial(eq(lease), any());
  }

  @Test
  void streamingSinkAndFinalDeliveryProduceIdenticalMaterialUuidForDocumentHandle() {
    DocumentRef docRef = new DocumentRef(DOC_ID, 3L);
    WorkRefSummary docSummary =
        WorkRefSummary.builder()
            .ref(docRef)
            .title("设计文档")
            .versionLabel("r3")
            .sourceTaskId(TASK)
            .goalRevision(1L)
            .touchedAt(Instant.EPOCH)
            .build();
    when(conversationStore.findReferenceByHandle(OWNER, CONV, "d3"))
        .thenReturn(Optional.of(new IndexedWorkRef("row-d3", "d3", docSummary)));
    when(workingSetStore.documentReads(OWNER, CONV)).thenReturn(List.of(docSummary));

    DocumentContent content =
        new DocumentContent(
            4, new DocNode(List.of(new ParagraphNode("p1", List.of(new TextNode("文档正文", null))))));
    KnowledgeApi.DocumentSnapshot snapshot =
        KnowledgeApi.DocumentSnapshot.builder()
            .id(DOC_ID)
            .title("设计文档")
            .content(content)
            .revision(3L)
            .updatedAt(Instant.EPOCH)
            .tags(List.of())
            .build();
    when(knowledge.readRevision(OWNER, DOC_ID, snapshot.revision()))
        .thenReturn(
            new KnowledgeApi.DocumentRevisionSnapshot(
                snapshot.id(), snapshot.title(), snapshot.content(), snapshot.revision()));
    when(knowledge.renderMarkdown(content))
        .thenReturn(new KnowledgeApi.MarkdownText("正文内容", List.of()));

    AtomicReference<MaterialContent> stored = new AtomicReference<>();
    Set<String> readIds = new HashSet<>();
    when(materialStore.material(lease, DOC_ID, 3L))
        .thenAnswer(inv -> Optional.ofNullable(stored.get()));
    when(materialStore.saveMaterial(eq(lease), any()))
        .thenAnswer(
            inv -> {
              MaterialContent incoming = inv.getArgument(1, MaterialContent.class);
              stored.compareAndSet(null, incoming);
              return stored.get();
            });
    doAnswer(
            inv -> {
              readIds.add(inv.getArgument(1, String.class));
              return null;
            })
        .when(materialStore)
        .recordRead(eq(lease), any(), anyInt(), anyInt());
    when(materialStore.readMaterialIds(OWNER, TASK, 1L)).thenAnswer(inv -> Set.copyOf(readIds));

    RunInput input = answerRun();
    when(taskStore.loadRunInput(lease)).thenReturn(input);
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);

    StringBuilder streamed = new StringBuilder();
    StreamSink rawSink =
        new StreamSink() {
          @Override
          public void accept(String text) {
            streamed.append(text);
          }

          @Override
          public void thinking(String text) {}

          @Override
          public void boundary() {}
        };
    AgentEngine engine =
        (runInput, sink, control, progressCheck) -> {
          sink.accept("结论见 [设计文档](dontskb-material:d");
          sink.accept("3)。");
          String full = "结论见 [设计文档](dontskb-material:d3)。";
          assertThat(progressCheck.apply(full).verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
          return new EngineRunResult.Completed(full, List.of());
        };
    TaskRunner runner =
        new TaskRunner(
            taskStore,
            delivery,
            engine,
            emptyProvider(),
            identity,
            new LoopProgressGuard(),
            providerOf(conversationStore),
            providerOf(citationResolver));

    runner.run(lease, rawSink, () -> true, () -> {}, () -> {}, () -> {}, () -> null);

    ArgumentCaptor<DeliveryAssessment> assessmentCaptor =
        ArgumentCaptor.forClass(DeliveryAssessment.class);
    verify(taskStore).finish(eq(lease), assessmentCaptor.capture(), eq(null));
    DeliveryAssessment finalAssessment = assessmentCaptor.getValue();
    String materialId = stored.get().metadata().id();
    String expected = "结论见 [设计文档](dontskb-material:" + materialId + ")。";

    assertThat(streamed.toString()).isEqualTo(expected);
    assertThat(finalAssessment.verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
    assertThat(finalAssessment.answer()).isEqualTo(expected);
    verify(materialStore, times(1)).saveMaterial(eq(lease), any());
  }

  @Test
  void streamingSinkAndFinalDeliveryExpandLivePublishedInlineRefWithoutTriggeringCitationRepair() {
    OutputRef outRef = new OutputRef(TASK, "out-live-3", 1, "sha-3", "outputs/report.html");
    WorkRefSummary outSummary =
        WorkRefSummary.builder()
            .ref(outRef)
            .title("report.html")
            .versionLabel("v1")
            .status("output")
            .sourceTaskId(TASK)
            .goalRevision(1L)
            .touchedAt(Instant.EPOCH)
            .build();
    AtomicReference<Optional<IndexedWorkRef>> dynamicOutput =
        new AtomicReference<>(Optional.empty());
    when(conversationStore.findReferenceByHandle(OWNER, CONV, "o3"))
        .thenAnswer(inv -> dynamicOutput.get());

    RunInput input = answerRun();
    when(taskStore.loadRunInput(lease)).thenReturn(input);
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);

    StringBuilder streamed = new StringBuilder();
    StreamSink rawSink =
        new StreamSink() {
          @Override
          public void accept(String text) {
            streamed.append(text);
          }

          @Override
          public void thinking(String text) {}

          @Override
          public void boundary() {}
        };
    AgentEngine engine =
        (runInput, sink, control, progressCheck) -> {
          // 模拟本轮执行中途调用 publish_output 登记 o3，随后立刻流式引用 o3。
          dynamicOutput.set(Optional.of(new IndexedWorkRef("row-o3", "o3", outSummary)));
          sink.accept("完整报告已生成：[report.html](dontskb-r");
          sink.accept("ef:o");
          sink.accept("3)，未知句柄 [缺失](dontskb-ref:o99) 原样保留。");
          String full = "完整报告已生成：[report.html](dontskb-ref:o3)，未知句柄 [缺失](dontskb-ref:o99) 原样保留。";
          DeliveryProgress progress = progressCheck.apply(full);
          assertThat(progress.verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
          assertThat(progress.discardCandidate()).isFalse();
          return new EngineRunResult.Completed(full, List.of());
        };
    TaskRunner runner =
        new TaskRunner(
            taskStore,
            delivery,
            engine,
            emptyProvider(),
            identity,
            new LoopProgressGuard(),
            providerOf(conversationStore),
            providerOf(citationResolver));

    runner.run(lease, rawSink, () -> true, () -> {}, () -> {}, () -> {}, () -> null);

    ArgumentCaptor<DeliveryAssessment> assessmentCaptor =
        ArgumentCaptor.forClass(DeliveryAssessment.class);
    verify(taskStore).finish(eq(lease), assessmentCaptor.capture(), eq(null));
    DeliveryAssessment finalAssessment = assessmentCaptor.getValue();
    String expected =
        "完整报告已生成：[report.html](dontskb-ref:output:"
            + TASK
            + "/out-live-3)，未知句柄 [缺失](dontskb-ref:o99) 原样保留。";

    assertThat(streamed.toString()).isEqualTo(expected);
    assertThat(finalAssessment.verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
    assertThat(finalAssessment.answer()).isEqualTo(expected);
  }

  private RunInput answerRun() {
    return RunInput.builder()
        .lease(lease)
        .goal("修改文档并回复结论")
        .deliveryRequirements(List.of(new AnswerRequirement("ans-1", 1L, "回复用户请求", true)))
        .build();
  }

  @SuppressWarnings("unchecked")
  private static <T> ObjectProvider<T> providerOf(T instance) {
    ObjectProvider<T> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(instance);
    return provider;
  }

  @SuppressWarnings("unchecked")
  private static <T> ObjectProvider<T> emptyProvider() {
    ObjectProvider<T> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(null);
    return provider;
  }
}
