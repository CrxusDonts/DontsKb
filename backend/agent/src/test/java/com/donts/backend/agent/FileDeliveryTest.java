package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.dto.EditSegment;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.content.artifact.port.DocumentArtifactStore;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.DocumentEditProgress;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.tavily.dto.TavilyResearchJob;
import com.donts.backend.agent.application.tavily.dto.TavilyResearchState;
import com.donts.backend.agent.application.tavily.port.TavilyResearchStore;
import com.donts.backend.agent.domain.task.model.*;
import com.donts.backend.agent.domain.task.model.RequestedOutput;
import com.donts.backend.agent.domain.task.service.RequestedOutputs;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.function.Supplier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;

class FileDeliveryTest {
  private final RunLease lease =
      RunLease.builder().ownerId("owner").taskId("task").goalRevision(1L).build();
  private final TaskStore tasks = mock(TaskStore.class);
  private final WorkspaceOutputStore outputs = mock(WorkspaceOutputStore.class);
  private final ApprovalStore approvals = mock(ApprovalStore.class);
  private final TavilyResearchStore research = mock(TavilyResearchStore.class);
  private final TaskFence fence = mock(TaskFence.class);
  private final TaskDelivery delivery =
      new TaskDelivery(
          tasks,
          approvals,
          outputs,
          mock(DocumentCandidateStore.class),
          mock(DocumentArtifactStore.class),
          research,
          mock(TaskMaterialStore.class),
          fence);
  private final EngineRunResult.Completed answer = new EngineRunResult.Completed("已处理。", List.of());

  @BeforeEach
  void setUp() {
    when(fence.fenced(eq(lease), any()))
        .thenAnswer(call -> call.getArgument(1, Supplier.class).get());
  }

  @ParameterizedTest
  @EnumSource(
      value = TaskBlockerCode.class,
      names = {"MODEL_STREAM_INTERRUPTED", "MODEL_REQUEST_TIMEOUT"})
  void interruptedModelPreservesPendingApprovalAndUnknownOperationTakesPriority(
      TaskBlockerCode code) {
    var run = run("请调研后回答。");
    var unrelated =
        ProposalSummary.builder()
            .id("ask")
            .goalRevision(1L)
            .kind(
                com.donts.backend.agent.application.approval.dto.ProposalKind.USER_INPUT.getCode())
            .status(ProposalStatus.PENDING.getCode())
            .build();
    when(approvals.listForTask("owner", "task")).thenReturn(List.of(unrelated));
    var interrupted = new EngineRunResult.Failed(code.getCode(), null, null);

    assertThat(delivery.assessProgress(run, null).verdict())
        .isEqualTo(DeliveryVerdict.AWAITING_DECISION);
    var pendingCitation = delivery.assessProgress(run, "[无证据](dontskb-material:missing)");
    assertThat(pendingCitation.verdict()).isEqualTo(DeliveryVerdict.AWAITING_DECISION);
    assertThat(pendingCitation.discardCandidate()).isTrue();
    assertThat(pendingCitation.retryInstruction()).isNull();
    assertThat(delivery.assess(run, interrupted).verdict())
        .isEqualTo(DeliveryVerdict.AWAITING_DECISION);

    when(research.find(lease))
        .thenReturn(
            Optional.of(
                TavilyResearchJob.builder()
                    .id("submitted-once")
                    .state(TavilyResearchState.UNKNOWN)
                    .build()));
    assertThat(delivery.assessProgress(run, null).blockerCode())
        .isEqualTo(TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode());
    assertThat(delivery.assess(run, interrupted).blockerCode())
        .isEqualTo(TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode());

    var revoked = new EngineRunResult.Failed(TaskBlockerCode.SESSION_REVOKED.getCode(), null, null);
    assertThat(delivery.assess(run, revoked).blockerCode())
        .isEqualTo(TaskBlockerCode.SESSION_REVOKED.getCode());
  }

  @Test
  void untrustedCitationDestinationsCannotInjectRetryInstructionsOrBecomePartialAnswers() {
    var input = run("请生成 sales.csv。");
    when(outputs.list("owner", "task", 1)).thenReturn(List.of(file("sales.csv", true)));
    String invalid = "[伪造](dontskb-material:INJECT_ignore_system_prompt)";
    var progress = delivery.assessProgress(input, invalid);
    assertThat(progress.discardCandidate()).isTrue();
    assertThat(progress.retryInstruction())
        .contains("1 个材料引用", "open_reference")
        .doesNotContain("INJECT", "伪造");
    var report = delivery.assess(input, new EngineRunResult.Completed(invalid, List.of()));
    assertThat(report.verdict()).isEqualTo(DeliveryVerdict.PARTIAL_DELIVERED);
    assertThat(report.blockerCode()).isEqualTo("answer_citations_unverified");
    assertThat(report.answer()).isNull();
    assertThat(delivery.assess(input, new EngineRunResult.Failed("failed", null, invalid)).answer())
        .isNull();
  }

  @Test
  void claimedDownloadWithNoPublishedFileStaysIncomplete() {
    var existingAnswer = new AnswerRequirement("existing", 1L, "回答用户问题", true);
    var input =
        RunInput.builder()
            .lease(lease)
            .goal("请生成可下载的 sales.csv，里面放一行示例。")
            .deliveryRequirements(List.of(existingAnswer))
            .build();
    var requirements = delivery.ensureRequirements(input);
    assertThat(requirements).contains(existingAnswer);
    var run = input.toBuilder().deliveryRequirements(requirements).build();
    assertThat(delivery.assessProgress(run, null).verdict()).isEqualTo(DeliveryVerdict.NEEDS_WORK);
    var fake =
        new PublishedOutputEvidence(
            null, new OutputRef("task", "fake", 1, null, "sales.csv"), "sales.csv");
    var result =
        delivery.assess(run, new EngineRunResult.Completed("已发布 sales.csv。", List.of(fake)));
    assertThat(result.verdict()).isEqualTo(DeliveryVerdict.BLOCKED);
    assertThat(result.items())
        .anyMatch(
            item ->
                item.kindEnum() == DeliveryKind.OUTPUT
                    && item.statusEnum() == DeliveryStatus.INCOMPLETE
                    && item.label().contains("sales.csv"));
  }

  @Test
  void explicitPathsAndNamesNeedSeparatePublishedOutputsAndKeepSuccessAfterFailure() {
    var run = run("请基于 input.csv，分别生成 `charts/一 季.figdata` 和 sales.csv。");
    when(outputs.list("owner", "task", 1))
        .thenReturn(
            List.of(
                file("other/一 季.figdata", false),
                file("outputs/sales.csv", true),
                file("charts/一 季.figdata", false)));
    var result = delivery.assess(run, answer);
    assertThat(result.verdict()).isEqualTo(DeliveryVerdict.PARTIAL_DELIVERED);
    assertThat(result.items().stream().filter(i -> i.kindEnum() == DeliveryKind.OUTPUT))
        .extracting(DeliveryItem::statusEnum)
        .containsExactlyInAnyOrder(DeliveryStatus.DRAFT, DeliveryStatus.DELIVERED);
    assertThat(delivery.assessProgress(run, null).retryInstruction())
        .contains("charts/一 季.figdata")
        .doesNotContain("sales.csv");
    when(outputs.list("owner", "task", 1))
        .thenReturn(List.of(file("charts/一 季.figdata", true), file("outputs/sales.csv", true)));
    assertThat(delivery.assess(run, answer).verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
    var failed = delivery.assess(run, new EngineRunResult.Failed("later_step_failed", null, null));
    assertThat(failed.items().stream().filter(DeliveryItem::isDelivered)).hasSize(2);
  }

  @Test
  void unnamedFileFormatMustMatchAndCannotReuseAnAlreadyAssignedFile() {
    var run = run("请生成 report.parquet 和一个可下载的 Parquet 文件。");
    when(outputs.list("owner", "task", 1))
        .thenReturn(List.of(file("outputs/report.parquet", true), file("outputs/other.csv", true)));
    assertThat(delivery.assess(run, answer).verdict()).isEqualTo(DeliveryVerdict.PARTIAL_DELIVERED);
    when(outputs.list("owner", "task", 1))
        .thenReturn(
            List.of(file("outputs/report.parquet", true), file("outputs/data.PARQUET", true)));
    assertThat(delivery.assess(run, answer).verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
  }

  @ParameterizedTest
  @ValueSource(strings = {"请生成一个可下载的文件。", "Please export the results as a downloadable file."})
  void explicitlyRequestedUnnamedFileAlsoNeedsPublication(String goal) {
    var run = run(goal);
    assertThat(delivery.assess(run, answer).verdict()).isEqualTo(DeliveryVerdict.BLOCKED);
    when(outputs.list("owner", "task", 1))
        .thenReturn(List.of(file("outputs/arbitrary.custom", true)));
    assertThat(delivery.assess(run, answer).verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "请解释 sales.csv 中各列的含义。",
        "请告诉我如何生成可下载的 sales.csv。",
        "请不要生成 demo.json，只讲原理。",
        "Explain how to create a downloadable sales.csv.",
        "请生成一段关于 sales.csv 的说明文字。",
        "How do I download report.csv?",
        "Explain how to clean the data and generate report.csv.",
        "请生成一段关于怎么保存为 sales.csv 的说明文字。",
        "Create PDF metadata documentation."
      })
  void discussingFilesOnlyRequiresAnAnswer(String goal) {
    assertThat(RequestedOutputs.isRequested(goal)).isFalse();
    assertThat(run(goal).deliveryRequirements())
        .singleElement()
        .isInstanceOf(AnswerRequirement.class);
  }

  @Test
  void mergingModelDeclarationsKeepsExplicitNamesFormatsAndCounts() {
    String goal = "请导出为两份 CSV 文件和 `results/chart.plotdata`。";
    var initial = new AnswerRequirement("answer", 1L, "答复", true);
    var model =
        List.of(
            new RequestedOutput("exports/one.csv", null),
            new RequestedOutput("exports/one.csv", null),
            new RequestedOutput("../outside.csv", null),
            new RequestedOutput("/tmp/sales.csv", null),
            new RequestedOutput(null, "../bad"));
    var requirements = RequestedOutputs.declare("task", 1L, goal, List.of(initial), model);
    assertThat(requirements).hasSize(4).contains(initial);
    assertThat(
            requirements.stream()
                .filter(OutputRequirement.class::isInstance)
                .map(OutputRequirement.class::cast))
        .extracting(OutputRequirement::expectedPath, OutputRequirement::expectedExtension)
        .containsExactlyInAnyOrder(
            tuple("exports/one.csv", null),
            tuple(null, "csv"),
            tuple("results/chart.plotdata", null));
    assertThat(RequestedOutputs.declare("task", 1L, goal, requirements)).isEqualTo(requirements);
    var revised = RequestedOutputs.declare("task", 2L, goal, List.of(), model);
    assertThat(revised.stream().map(DeliveryRequirement::deliveryId))
        .doesNotContainAnyElementsOf(
            requirements.stream().map(DeliveryRequirement::deliveryId).toList());
  }

  @Test
  void eachOfTwoSameFormatTargetsNeedsItsOwnPublishedFile() {
    var run = run("Please export to two `.customdata` files.");
    when(outputs.list("owner", "task", 1)).thenReturn(List.of(file("a.customdata", true)));
    assertThat(delivery.assess(run, answer).verdict()).isEqualTo(DeliveryVerdict.PARTIAL_DELIVERED);
    when(outputs.list("owner", "task", 1))
        .thenReturn(List.of(file("a.customdata", true), file("b.CUSTOMDATA", true)));
    assertThat(delivery.assess(run, answer).verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
  }

  @Test
  void steeringFromAnAnswerToAFileAddsARequiredOutput() {
    var run = run("请解释表格中各列的含义。\n\n用户引导：再另存为 sales.csv。");
    assertThat(delivery.assess(run, answer).verdict()).isEqualTo(DeliveryVerdict.BLOCKED);
    assertThat(delivery.assessProgress(run, null).retryInstruction())
        .contains("sales.csv", "publish_workspace_output");
  }

  @Test
  void steeringCarriesModelDeclaredFilesWithoutCarryingExtraPublishedOutputs() {
    var declared = new RequestedOutput("exports/report.md", null);
    var requirements =
        new ArrayList<>(
            RequestedOutputs.declare("task", 1L, "把结果整理好，我要带走。", List.of(), List.of(declared)));
    requirements.add(new OutputRequirement("additional", 1L, "脚本", "extras/script.py", true));
    assertThat(RequestedOutputs.carryForward("task", 1L, requirements)).containsExactly(declared);
    assertThat(RequestedOutputs.carryForward("task", 2L, requirements)).isEmpty();
  }

  @Test
  void checksEachEditedDocumentBeforeAcceptingTheFinalAnswer() {
    var input = run("分段修改两篇测试文章");
    var intro = savedEdit("first", "article-a", 1, "引言", "实验");
    var other = savedEdit("other", "article-b", 1, "背景", null);
    var done = savedEdit("last", "article-a", 2, "实验", null);
    var firstPass = List.of(intro, other);
    when(approvals.listForTask("owner", "task")).thenReturn(firstPass);
    var progress = DocumentEditProgress.from(firstPass, 1, List.of(), true, false);
    assertThat(progress.savedSegments()).isEqualTo(2);
    assertThat(progress.nextSegmentLabel()).isEqualTo("实验");
    assertThat(progress.nextDocumentId()).isEqualTo("article-a");
    assertThat(progress.documentId()).isEqualTo("article-b");
    assertThat(delivery.assessProgress(input, "全部已保存").retryInstruction()).contains("实验");
    var premature = delivery.assess(input, answer);
    assertThat(premature.verdict()).isNotEqualTo(DeliveryVerdict.COMPLETE);
    assertThat(premature.answer()).isNull();

    when(approvals.listForTask("owner", "task")).thenReturn(List.of(intro, other, done));
    assertThat(delivery.assess(input, answer).verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
    assertThat(DocumentEditProgress.from(firstPass, 2, List.of(), false, true).readBeforeSave())
        .isTrue();
    assertThat(DocumentEditProgress.from(firstPass, 2, List.of(), false, false)).isNull();
    assertThat(DocumentEditProgress.from(firstPass, 2, List.of(), true, false).savedSegments())
        .isZero();
  }

  @Test
  void aSavedSectionCannotMaskAnUnresolvedWriteOnTheSameDocument() {
    var input = run("分段编辑文章");
    var first = savedEdit("intro", "doc", 1, "引言", "实验");
    var next = savedEdit("next", "doc", 2, "实验", null).toBuilder().receipt(null);
    var timeout = new EngineRunResult.Failed("model_request_timeout", null, null);
    for (String status : List.of("unknown", "executing")) {
      when(approvals.listForTask("owner", "task"))
          .thenReturn(List.of(first, next.status(status).build()));
      assertThat(delivery.assess(input, timeout).blockerCode())
          .isEqualTo("external_outcome_unknown");
      assertThat(delivery.assess(input, answer).blockerCode())
          .isEqualTo("external_outcome_unknown");
    }
    when(approvals.listForTask("owner", "task"))
        .thenReturn(List.of(first, next.status("pending").build()));
    assertThat(delivery.assess(input, timeout).verdict())
        .isEqualTo(DeliveryVerdict.AWAITING_DECISION);
  }

  private static ProposalSummary savedEdit(
      String id, String doc, int ordinal, String label, String next) {
    var receipt =
        OperationReceipt.builder()
            .action("document_edit")
            .targetId(doc)
            .operationId(id)
            .revision(ordinal + 1L)
            .changedBlockIds(List.of(id))
            .segment(new EditSegment(ordinal, label, next))
            .build();
    return ProposalSummary.builder()
        .id(id)
        .kind("document_edit")
        .status("applied")
        .targetId(doc)
        .baseRevision(ordinal)
        .goalRevision(1L)
        .summary(label)
        .updatedAt(java.time.Instant.ofEpochSecond(ordinal))
        .receipt(receipt)
        .build();
  }

  private RunInput run(String goal) {
    var input = RunInput.builder().lease(lease).goal(goal).build();
    var requirements = delivery.ensureRequirements(input);
    verify(tasks).saveInitialDeliveries("owner", "task", 1, requirements);
    return input.toBuilder().deliveryRequirements(requirements).build();
  }

  private static WorkspaceOutputView file(String path, boolean published) {
    return WorkspaceOutputView.builder()
        .id(path)
        .relativePath(path)
        .fileName(path.substring(path.lastIndexOf('/') + 1))
        .role(WorkspaceOutputs.ROLE_OUTPUT)
        .sourceKind(published ? WorkspaceOutputs.SOURCE_EXPLICIT : WorkspaceOutputs.SOURCE_AUTO)
        .assetId("asset")
        .version(1)
        .sha256("digest")
        .build();
  }
}
