package com.donts.backend.agent.v2;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.content.artifact.port.DocumentArtifactStore;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.tavily.port.TavilyResearchStore;
import com.donts.backend.agent.domain.task.model.AgentTask;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryKind;
import com.donts.backend.agent.domain.task.model.DeliveryStatus;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.DraftOutputEvidence;
import com.donts.backend.agent.domain.task.model.EditRequirement;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.OutputRequirement;
import com.donts.backend.agent.domain.task.model.PreparedEditEvidence;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.agent.domain.task.model.PublishedOutputEvidence;
import com.donts.backend.agent.domain.task.model.SavedEditEvidence;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.model.TaskEventIntent;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.model.TaskTransition;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class AgentTaskDomainTest {
  /** 测试任务稳定标识。 */
  private static final String TASK_ID = "00000000-0000-0000-0000-000000000101";

  /** 测试会话稳定标识。 */
  private static final String CONVERSATION_ID = "00000000-0000-0000-0000-000000000102";

  /** 测试账号标识。 */
  private static final String OWNER_ID = "owner-1";

  /** 测试运行标识一。 */
  private static final String RUN_ID = "run-1";

  /** 测试会话摘要一。 */
  private static final String SESSION_DIGEST = "digest-1";

  /** 测试更新后的会话摘要。 */
  private static final String UPDATED_DIGEST = "digest-2";

  /** 测试初始目标正文。 */
  private static final String INITIAL_GOAL = "整理本周技术调研并输出文档";

  /** 测试文档标识一。 */
  private static final String DOC_ID = "00000000-0000-0000-0000-000000000201";

  /** 测试文档标识二。 */
  private static final String OTHER_DOC_ID = "00000000-0000-0000-0000-000000000202";

  /** 测试编辑交付项标识一。 */
  private static final String EDIT_DELIVERY_V1 = "del-edit-1";

  /** 测试编辑交付项标识二（引导后新修订）。 */
  private static final String EDIT_DELIVERY_V2 = "del-edit-2";

  /** 测试产物交付项标识。 */
  private static final String OUTPUT_DELIVERY_ID = "del-out-1";

  /** 测试产物相对路径。 */
  private static final String OUTPUT_PATH = "reports/summary.md";

  /** 测试产物文件名。 */
  private static final String OUTPUT_FILE = "summary.md";

  /** 测试产物标识。 */
  private static final String OUTPUT_ID = "out-1";

  /** 测试操作回执标识。 */
  private static final String RECEIPT_OP_ID = "op-receipt-1";

  /** 测试提案标识。 */
  private static final String PROPOSAL_ID = "prop-1";

  /** 测试产物校验摘要。 */
  private static final String OUTPUT_SHA = "a".repeat(64);

  @Test
  void claimTransitionsQueuedTaskToRunningAndIncrementsFence() {
    AgentTask queued =
        baseTask(TaskStatus.QUEUED).toBuilder()
            .fence(2L)
            .blocker(TaskBlockerCode.EXECUTION_INTERRUPTED.getCode())
            .build();

    TaskTransition transition = queued.claim("  " + RUN_ID + "  ");
    AgentTask next = transition.next();

    assertThat(next.status()).isEqualTo(TaskStatus.RUNNING);
    assertThat(next.fence()).isEqualTo(3L);
    assertThat(next.currentRunId()).isEqualTo(RUN_ID);
    assertThat(next.blocker()).isNull();
    assertThat(transition.invalidatePendingProposals()).isFalse();
    assertThat(transition.openNewBudgetEpoch()).isFalse();
    assertThat(transition.closeActiveStream()).isFalse();
    assertThat(transition.requeue()).isFalse();
    assertThat(transition.eventIntent()).isEqualTo(TaskEventIntent.TASK);
  }

  @Test
  void claimRejectsNonQueuedStatusesAndBlankRunId() {
    for (TaskStatus status :
        List.of(
            TaskStatus.RUNNING,
            TaskStatus.STOPPING,
            TaskStatus.WAITING_CONFIRMATION,
            TaskStatus.COMPLETED,
            TaskStatus.BLOCKED,
            TaskStatus.CANCELLED)) {
      AgentTask task = baseTask(status);
      assertConflict(() -> task.claim(RUN_ID));
    }

    AgentTask queued = baseTask(TaskStatus.QUEUED);
    assertInvalidInput(() -> queued.claim(null));
    assertInvalidInput(() -> queued.claim("   "));
  }

  @Test
  void steerAdvancesGoalRevisionForRunningAndRequeuesWaitingConfirmation() {
    AgentTask running =
        baseTask(TaskStatus.RUNNING).toBuilder().goalRevision(1L).hasPendingProposals(true).build();

    TaskTransition runningSteer = running.steer(1L, " 补充性能对比表 ", UPDATED_DIGEST);
    AgentTask nextRunning = runningSteer.next();
    assertThat(nextRunning.status()).isEqualTo(TaskStatus.RUNNING);
    assertThat(nextRunning.goalRevision()).isEqualTo(2L);
    assertThat(nextRunning.goal()).isEqualTo(INITIAL_GOAL + "\n\n用户引导：补充性能对比表");
    assertThat(nextRunning.sessionDigest()).isEqualTo(UPDATED_DIGEST);
    assertThat(nextRunning.hasPendingProposals()).isFalse();
    assertThat(runningSteer.invalidatePendingProposals()).isTrue();
    assertThat(runningSteer.openNewBudgetEpoch()).isFalse();
    assertThat(runningSteer.closeActiveStream()).isTrue();
    assertThat(runningSteer.requeue()).isFalse();
    assertThat(runningSteer.eventIntent()).isEqualTo(TaskEventIntent.TASK);

    AgentTask waiting =
        baseTask(TaskStatus.WAITING_CONFIRMATION).toBuilder()
            .goalRevision(2L)
            .answer("旧答复")
            .blocker(TaskBlockerCode.APPROVAL_REQUIRED.getCode())
            .hasPendingProposals(true)
            .build();

    TaskTransition waitingSteer = waiting.steer(2L, "改用更简短的标题", null);
    AgentTask nextWaiting = waitingSteer.next();
    assertThat(nextWaiting.status()).isEqualTo(TaskStatus.QUEUED);
    assertThat(nextWaiting.goalRevision()).isEqualTo(3L);
    assertThat(nextWaiting.sessionDigest()).isEqualTo(SESSION_DIGEST);
    assertThat(nextWaiting.answer()).isNull();
    assertThat(nextWaiting.blocker()).isNull();
    assertThat(nextWaiting.hasPendingProposals()).isFalse();
    assertThat(waitingSteer.invalidatePendingProposals()).isTrue();
    assertThat(waitingSteer.openNewBudgetEpoch()).isFalse();
    assertThat(waitingSteer.closeActiveStream()).isTrue();
    assertThat(waitingSteer.requeue()).isTrue();
    assertThat(waitingSteer.eventIntent()).isEqualTo(TaskEventIntent.TASK);
  }

  @Test
  void steerRejectsIllegalStatesRevisionMismatchWorkflowAndInFlightExternalAction() {
    for (TaskStatus status :
        List.of(
            TaskStatus.QUEUED,
            TaskStatus.STOPPING,
            TaskStatus.COMPLETED,
            TaskStatus.BLOCKED,
            TaskStatus.CANCELLED)) {
      AgentTask task = baseTask(status);
      assertConflict(() -> task.steer(1L, "追加要求", UPDATED_DIGEST));
    }

    AgentTask running = baseTask(TaskStatus.RUNNING).toBuilder().goalRevision(3L).build();
    assertConflict(() -> running.steer(2L, "修订不匹配", UPDATED_DIGEST));
    assertConflict(() -> running.steer(3L, "  ", UPDATED_DIGEST));

    AgentTask workflowTask = running.toBuilder().workflowBacked(true).build();
    assertConflict(() -> workflowTask.steer(3L, "修改工作流目标", UPDATED_DIGEST));

    AgentTask externalInFlight = running.toBuilder().hasInFlightExternalAction(true).build();
    assertConflict(() -> externalInFlight.steer(3L, "外部执行中引导", UPDATED_DIGEST));
  }

  @Test
  void editQueuedReplacesGoalAndRejectsNonQueuedOrRevisionMismatch() {
    AgentTask queued =
        baseTask(TaskStatus.QUEUED).toBuilder().goalRevision(1L).hasPendingProposals(true).build();

    TaskTransition edited = queued.editQueued(1L, "  改为分析数据库索引  ", UPDATED_DIGEST);
    AgentTask next = edited.next();
    assertThat(next.status()).isEqualTo(TaskStatus.QUEUED);
    assertThat(next.goal()).isEqualTo("改为分析数据库索引");
    assertThat(next.goalRevision()).isEqualTo(2L);
    assertThat(next.sessionDigest()).isEqualTo(UPDATED_DIGEST);
    assertThat(next.hasPendingProposals()).isFalse();
    assertThat(edited.invalidatePendingProposals()).isTrue();
    assertThat(edited.openNewBudgetEpoch()).isFalse();
    assertThat(edited.closeActiveStream()).isTrue();
    assertThat(edited.requeue()).isFalse();
    assertThat(edited.eventIntent()).isEqualTo(TaskEventIntent.TASK);

    assertConflict(() -> queued.editQueued(99L, "修订冲突", UPDATED_DIGEST));
    assertConflict(
        () ->
            queued.toBuilder().workflowBacked(true).build().editQueued(1L, "新目标", UPDATED_DIGEST));
    assertConflict(
        () ->
            queued.toBuilder()
                .hasInFlightExternalAction(true)
                .build()
                .editQueued(1L, "新目标", UPDATED_DIGEST));

    for (TaskStatus status :
        List.of(
            TaskStatus.RUNNING,
            TaskStatus.STOPPING,
            TaskStatus.WAITING_CONFIRMATION,
            TaskStatus.COMPLETED,
            TaskStatus.BLOCKED,
            TaskStatus.CANCELLED)) {
      AgentTask nonQueued = baseTask(status);
      assertConflict(() -> nonQueued.editQueued(1L, "非排队不可改", UPDATED_DIGEST));
    }
  }

  @Test
  void resumeBlockedTaskOpensNewBudgetEpochAndRejectsIllegalStates() {
    AgentTask blocked =
        baseTask(TaskStatus.BLOCKED).toBuilder()
            .goalRevision(2L)
            .budgetEpoch(1)
            .currentRunId(RUN_ID)
            .answer("部分答复")
            .blocker(TaskBlockerCode.MODEL_EXECUTION_FAILED.getCode())
            .build();

    TaskTransition resumed = blocked.resume(2L, UPDATED_DIGEST);
    AgentTask next = resumed.next();
    assertThat(next.status()).isEqualTo(TaskStatus.QUEUED);
    assertThat(next.budgetEpoch()).isEqualTo(2);
    assertThat(next.sessionDigest()).isEqualTo(UPDATED_DIGEST);
    assertThat(next.answer()).isNull();
    assertThat(next.blocker()).isNull();
    assertThat(next.currentRunId()).isNull();
    assertThat(resumed.invalidatePendingProposals()).isFalse();
    assertThat(resumed.openNewBudgetEpoch()).isTrue();
    assertThat(resumed.closeActiveStream()).isFalse();
    assertThat(resumed.requeue()).isTrue();
    assertThat(resumed.eventIntent()).isEqualTo(TaskEventIntent.TASK);

    assertConflict(() -> blocked.resume(1L, UPDATED_DIGEST));
    assertConflict(
        () ->
            blocked.toBuilder().hasInFlightExternalAction(true).build().resume(2L, UPDATED_DIGEST));

    AgentTask unknownDelivery = blocked.toBuilder().hasUnknownDelivery(true).build();
    assertConflict(() -> unknownDelivery.resume(2L, UPDATED_DIGEST));
    AgentTask unknownOutcome =
        blocked.toBuilder().blocker(TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode()).build();
    assertConflict(() -> unknownOutcome.resume(2L, UPDATED_DIGEST));

    for (String blocker :
        List.of("revision_conflict", "tavily_not_configured", "proposal_rejected")) {
      AgentTask workflow = blocked.toBuilder().workflowBacked(true).blocker(blocker).build();
      assertConflict(() -> workflow.resume(2L, UPDATED_DIGEST));
    }

    for (TaskStatus status :
        List.of(
            TaskStatus.QUEUED,
            TaskStatus.RUNNING,
            TaskStatus.STOPPING,
            TaskStatus.WAITING_CONFIRMATION,
            TaskStatus.COMPLETED,
            TaskStatus.CANCELLED)) {
      AgentTask task = baseTask(status);
      assertConflict(() -> task.resume(1L, UPDATED_DIGEST));
    }
  }

  @Test
  void cancelHandlesDirectCancellableRunningAndIdempotentStates() {
    for (TaskStatus status :
        List.of(TaskStatus.QUEUED, TaskStatus.WAITING_CONFIRMATION, TaskStatus.BLOCKED)) {
      AgentTask task =
          baseTask(status).toBuilder()
              .hasPendingProposals(true)
              .answer("待清理")
              .blocker(TaskBlockerCode.COMPLETION_CHECK_FAILED.getCode())
              .build();
      TaskTransition cancelled = task.cancel();
      assertThat(cancelled.next().status()).isEqualTo(TaskStatus.CANCELLED);
      assertThat(cancelled.next().hasPendingProposals()).isFalse();
      assertThat(cancelled.next().answer()).isNull();
      assertThat(cancelled.next().blocker()).isNull();
      assertThat(cancelled.invalidatePendingProposals()).isTrue();
      assertThat(cancelled.openNewBudgetEpoch()).isFalse();
      assertThat(cancelled.closeActiveStream()).isFalse();
      assertThat(cancelled.requeue()).isFalse();
      assertThat(cancelled.eventIntent()).isEqualTo(TaskEventIntent.TASK);
    }

    AgentTask running = baseTask(TaskStatus.RUNNING);
    TaskTransition stopping = running.cancel();
    assertThat(stopping.next().status()).isEqualTo(TaskStatus.STOPPING);
    assertThat(stopping.invalidatePendingProposals()).isFalse();
    assertThat(stopping.closeActiveStream()).isFalse();
    assertThat(stopping.requeue()).isFalse();
    assertThat(stopping.eventIntent()).isEqualTo(TaskEventIntent.TASK);

    for (TaskStatus status :
        List.of(TaskStatus.STOPPING, TaskStatus.COMPLETED, TaskStatus.CANCELLED)) {
      AgentTask terminal = baseTask(status);
      TaskTransition noop = terminal.cancel();
      assertThat(noop.next()).isSameAs(terminal);
      assertThat(noop.invalidatePendingProposals()).isFalse();
      assertThat(noop.openNewBudgetEpoch()).isFalse();
      assertThat(noop.closeActiveStream()).isFalse();
      assertThat(noop.requeue()).isFalse();
      assertThat(noop.eventIntent()).isEqualTo(TaskEventIntent.NONE);
    }
  }

  @Test
  void finishRejectsFencingMismatchRunIdMismatchAndNonActiveStatus() {
    AgentTask running =
        baseTask(TaskStatus.RUNNING).toBuilder().fence(5L).currentRunId(RUN_ID).build();
    DeliveryAssessment complete =
        new DeliveryAssessment(DeliveryVerdict.COMPLETE, List.of(), "完成", null, null);

    assertLeaseLost(() -> running.finish(RUN_ID, 4L, 1L, complete, null));
    assertLeaseLost(() -> running.finish("run-stale", 5L, 1L, complete, null));

    for (TaskStatus status :
        List.of(
            TaskStatus.QUEUED,
            TaskStatus.WAITING_CONFIRMATION,
            TaskStatus.COMPLETED,
            TaskStatus.BLOCKED,
            TaskStatus.CANCELLED)) {
      AgentTask inactive = baseTask(status).toBuilder().fence(5L).currentRunId(RUN_ID).build();
      assertLeaseLost(() -> inactive.finish(RUN_ID, 5L, 1L, complete, null));
    }
  }

  @Test
  void finishTransitionsAcrossStoppingGoalDriftApprovalCompletedAndBlocked() {
    AgentTask stopping =
        baseTask(TaskStatus.STOPPING).toBuilder()
            .fence(4L)
            .currentRunId(RUN_ID)
            .hasPendingProposals(true)
            .build();
    TaskTransition stopFinish = stopping.finish(RUN_ID, 4L, 1L, null, null);
    assertThat(stopFinish.next().status()).isEqualTo(TaskStatus.CANCELLED);
    assertThat(stopFinish.next().currentRunId()).isNull();
    assertThat(stopFinish.invalidatePendingProposals()).isTrue();
    assertThat(stopFinish.closeActiveStream()).isTrue();
    assertThat(stopFinish.requeue()).isFalse();
    assertThat(stopFinish.eventIntent()).isEqualTo(TaskEventIntent.TASK);

    AgentTask drifted =
        baseTask(TaskStatus.RUNNING).toBuilder()
            .fence(4L)
            .goalRevision(2L)
            .currentRunId(RUN_ID)
            .build();
    DeliveryAssessment complete =
        new DeliveryAssessment(DeliveryVerdict.COMPLETE, List.of(), "最终回答", null, null);
    TaskTransition requeued = drifted.finish(RUN_ID, 4L, 1L, complete, null);
    assertThat(requeued.next().status()).isEqualTo(TaskStatus.QUEUED);
    assertThat(requeued.next().answer()).isNull();
    assertThat(requeued.next().currentRunId()).isNull();
    assertThat(requeued.invalidatePendingProposals()).isFalse();
    assertThat(requeued.closeActiveStream()).isTrue();
    assertThat(requeued.requeue()).isTrue();
    assertThat(requeued.eventIntent()).isEqualTo(TaskEventIntent.TASK);

    AgentTask awaitingTask =
        baseTask(TaskStatus.RUNNING).toBuilder()
            .fence(4L)
            .currentRunId(RUN_ID)
            .hasPendingProposals(true)
            .build();
    DeliveryAssessment awaiting =
        new DeliveryAssessment(DeliveryVerdict.AWAITING_DECISION, List.of(), null, null, null);
    TaskTransition paused = awaitingTask.finish(RUN_ID, 4L, 1L, awaiting, null);
    assertThat(paused.next().status()).isEqualTo(TaskStatus.WAITING_CONFIRMATION);
    assertThat(paused.invalidatePendingProposals()).isFalse();
    assertThat(paused.closeActiveStream()).isTrue();
    assertThat(paused.requeue()).isFalse();
    assertThat(paused.eventIntent()).isEqualTo(TaskEventIntent.APPROVAL);

    AgentTask running =
        baseTask(TaskStatus.RUNNING).toBuilder().fence(4L).currentRunId(RUN_ID).build();
    TaskTransition done = running.finish(RUN_ID, 4L, 1L, complete, null);
    assertThat(done.next().status()).isEqualTo(TaskStatus.COMPLETED);
    assertThat(done.next().answer()).isEqualTo("最终回答");
    assertThat(done.next().blocker()).isNull();
    assertThat(done.invalidatePendingProposals()).isFalse();
    assertThat(done.closeActiveStream()).isTrue();
    assertThat(done.eventIntent()).isEqualTo(TaskEventIntent.RESULT);

    DeliveryAssessment partial =
        new DeliveryAssessment(DeliveryVerdict.PARTIAL_DELIVERED, List.of(), "已产出部分报告", null, null);
    TaskTransition partialBlocked = running.finish(RUN_ID, 4L, 1L, partial, null);
    assertThat(partialBlocked.next().status()).isEqualTo(TaskStatus.BLOCKED);
    assertThat(partialBlocked.next().answer()).isEqualTo("已产出部分报告");
    assertThat(partialBlocked.next().blocker())
        .isEqualTo(TaskBlockerCode.PARTIAL_DELIVERY.getCode());
    assertThat(partialBlocked.invalidatePendingProposals()).isTrue();
    assertThat(partialBlocked.closeActiveStream()).isTrue();
    assertThat(partialBlocked.eventIntent()).isEqualTo(TaskEventIntent.ERROR);

    TaskTransition forcedRevoked =
        running.finish(RUN_ID, 4L, 1L, complete, TaskBlockerCode.SESSION_REVOKED.getCode());
    assertThat(forcedRevoked.next().status()).isEqualTo(TaskStatus.BLOCKED);
    assertThat(forcedRevoked.next().answer()).isNull();
    assertThat(forcedRevoked.next().blocker()).isEqualTo(TaskBlockerCode.SESSION_REVOKED.getCode());
    assertThat(forcedRevoked.invalidatePendingProposals()).isTrue();
    assertThat(forcedRevoked.eventIntent()).isEqualTo(TaskEventIntent.ERROR);
  }

  @Test
  void editRequirementEnforcesRevisionIdentityAndRejectsPreparedOrStaleDeliveryId() {
    EditRequirement reqV1 =
        EditRequirement.builder()
            .deliveryId(EDIT_DELIVERY_V1)
            .goalRevision(1L)
            .label("更新架构文档")
            .documentId(DOC_ID)
            .baseRevision(3L)
            .required(true)
            .build();

    assertInvalidInput(() -> new SavedEditEvidence(reqV1, 3L, RECEIPT_OP_ID));
    assertInvalidInput(() -> new SavedEditEvidence(reqV1, 2L, RECEIPT_OP_ID));

    SavedEditEvidence validSaved = new SavedEditEvidence(reqV1, 4L, RECEIPT_OP_ID);
    assertThat(reqV1.fulfilledBy(validSaved)).isTrue();
    DeliveryItem delivered = reqV1.evaluate(List.of(validSaved));
    assertThat(delivered.statusEnum()).isEqualTo(DeliveryStatus.DELIVERED);
    assertThat(delivered.ref()).isEqualTo(new DocumentRef(DOC_ID, 4L));
    assertThat(delivered.receiptOperationId()).isEqualTo(RECEIPT_OP_ID);

    PreparedEditEvidence pendingPrepared =
        new PreparedEditEvidence(EDIT_DELIVERY_V1, PROPOSAL_ID, "pending", DOC_ID);
    assertThat(reqV1.fulfilledBy(pendingPrepared)).isFalse();
    DeliveryItem pendingItem = reqV1.evaluate(List.of(pendingPrepared));
    assertThat(pendingItem.statusEnum()).isEqualTo(DeliveryStatus.PENDING_APPROVAL);
    assertThat(pendingItem.ref())
        .isEqualTo(new ProposalRef(PROPOSAL_ID, DeliveryKind.DOCUMENT_EDIT.getCode(), DOC_ID));

    PreparedEditEvidence draftPrepared =
        new PreparedEditEvidence(EDIT_DELIVERY_V1, null, "draft", DOC_ID);
    assertThat(reqV1.fulfilledBy(draftPrepared)).isFalse();
    assertThat(reqV1.evaluate(List.of(draftPrepared)).statusEnum()).isEqualTo(DeliveryStatus.DRAFT);

    PreparedEditEvidence unknownPrepared =
        new PreparedEditEvidence(EDIT_DELIVERY_V1, PROPOSAL_ID, "unknown", DOC_ID);
    assertThat(reqV1.evaluate(List.of(unknownPrepared)).statusEnum())
        .isEqualTo(DeliveryStatus.UNKNOWN);

    EditRequirement otherDocReq = reqV1.toBuilder().documentId(OTHER_DOC_ID).build();
    SavedEditEvidence otherDocSaved = new SavedEditEvidence(otherDocReq, 4L, RECEIPT_OP_ID);
    assertThat(reqV1.fulfilledBy(otherDocSaved)).isFalse();
    assertThat(reqV1.evaluate(List.of(otherDocSaved)).statusEnum())
        .isEqualTo(DeliveryStatus.INCOMPLETE);

    EditRequirement steeredReqV2 =
        reqV1.toBuilder().deliveryId(EDIT_DELIVERY_V2).goalRevision(2L).build();
    assertThat(steeredReqV2.fulfilledBy(validSaved)).isFalse();
    assertThat(steeredReqV2.evaluate(List.of(validSaved)).statusEnum())
        .isEqualTo(DeliveryStatus.INCOMPLETE);
  }

  @Test
  void outputRequirementDistinguishesPublishedFromDraftAndPreservesPartialDelivery() {
    OutputRequirement outputReq =
        new OutputRequirement(OUTPUT_DELIVERY_ID, 1L, "生成周报文件", OUTPUT_PATH, true);
    OutputRef outputRef = new OutputRef(TASK_ID, OUTPUT_ID, 1, OUTPUT_SHA, OUTPUT_PATH);

    DraftOutputEvidence draftEvidence = new DraftOutputEvidence(OUTPUT_DELIVERY_ID, outputRef);
    DeliveryItem draftItem = outputReq.evaluate(List.of(draftEvidence));
    assertThat(draftItem.statusEnum()).isEqualTo(DeliveryStatus.DRAFT);
    assertThat(draftItem.isDelivered()).isFalse();
    assertThat(draftItem.reason()).isEqualTo("output_unpublished");
    assertThat(draftItem.nextAction()).isEqualTo("publish_workspace_output");

    PublishedOutputEvidence wrongDelivery =
        new PublishedOutputEvidence("del-other", outputRef, OUTPUT_FILE);
    assertThat(outputReq.evaluate(List.of(wrongDelivery)).statusEnum())
        .isEqualTo(DeliveryStatus.INCOMPLETE);

    PublishedOutputEvidence published =
        new PublishedOutputEvidence(OUTPUT_DELIVERY_ID, outputRef, OUTPUT_FILE);
    DeliveryItem deliveredOutput = outputReq.evaluate(List.of(published, draftEvidence));
    assertThat(deliveredOutput.statusEnum()).isEqualTo(DeliveryStatus.DELIVERED);
    assertThat(deliveredOutput.isDelivered()).isTrue();
    assertThat(deliveredOutput.ref()).isEqualTo(outputRef);

    EditRequirement failedFollowUpReq =
        EditRequirement.builder()
            .deliveryId(EDIT_DELIVERY_V1)
            .goalRevision(1L)
            .label("写回知识库文档")
            .documentId(DOC_ID)
            .baseRevision(1L)
            .required(true)
            .build();
    DeliveryItem incompleteEdit = failedFollowUpReq.evaluate(List.of(published));
    assertThat(incompleteEdit.statusEnum()).isEqualTo(DeliveryStatus.INCOMPLETE);

    DeliveryAssessment partialDomainAssessment =
        new DeliveryAssessment(
            DeliveryVerdict.PARTIAL_DELIVERED,
            List.of(deliveredOutput, incompleteEdit),
            "已发布周报，但写回知识库失败",
            null,
            TaskBlockerCode.MODEL_EXECUTION_FAILED.getCode());
    assertThat(partialDomainAssessment.hasDeliveredItems()).isTrue();
    assertThat(partialDomainAssessment.isComplete()).isFalse();
    assertThat(partialDomainAssessment.items().getFirst().statusEnum())
        .isEqualTo(DeliveryStatus.DELIVERED);

    DeliveryAssessment serviceAssessment =
        assessPartialFailureViaTaskDelivery(outputReq, failedFollowUpReq);
    assertThat(serviceAssessment.verdict()).isEqualTo(DeliveryVerdict.PARTIAL_DELIVERED);
    assertThat(serviceAssessment.hasDeliveredItems()).isTrue();
    assertThat(serviceAssessment.items())
        .anySatisfy(
            item -> {
              assertThat(item.deliveryId()).isEqualTo(OUTPUT_DELIVERY_ID);
              assertThat(item.statusEnum()).isEqualTo(DeliveryStatus.DELIVERED);
              assertThat(item.ref()).isEqualTo(outputRef);
            })
        .anySatisfy(
            item -> {
              assertThat(item.deliveryId()).isEqualTo(EDIT_DELIVERY_V1);
              assertThat(item.statusEnum()).isEqualTo(DeliveryStatus.INCOMPLETE);
            });
  }

  private DeliveryAssessment assessPartialFailureViaTaskDelivery(
      OutputRequirement outputReq, EditRequirement editReq) {
    TaskStore taskStore = mock(TaskStore.class);
    ApprovalStore approvalStore = mock(ApprovalStore.class);
    WorkspaceOutputStore outputStore = mock(WorkspaceOutputStore.class);
    DocumentCandidateStore candidateStore = mock(DocumentCandidateStore.class);
    DocumentArtifactStore artifactStore = mock(DocumentArtifactStore.class);
    TavilyResearchStore researchStore = mock(TavilyResearchStore.class);
    TaskMaterialStore materialStore = mock(TaskMaterialStore.class);
    TaskFence fence = mock(TaskFence.class);

    RunLease lease =
        RunLease.builder()
            .runId(RUN_ID)
            .taskId(TASK_ID)
            .conversationId(CONVERSATION_ID)
            .ownerId(OWNER_ID)
            .sessionDigest(SESSION_DIGEST)
            .fencing(1L)
            .goalRevision(1L)
            .build();
    WorkspaceOutputView publishedView =
        WorkspaceOutputView.builder()
            .id(OUTPUT_ID)
            .relativePath(OUTPUT_PATH)
            .workspacePath("/workspace/" + OUTPUT_PATH)
            .fileName(OUTPUT_FILE)
            .role(WorkspaceOutputs.ROLE_OUTPUT)
            .contentType("text/markdown")
            .size(128L)
            .sha256(OUTPUT_SHA)
            .assetId("asset-1")
            .sourceKind(WorkspaceOutputs.SOURCE_EXPLICIT)
            .version(1)
            .createdAt(Instant.EPOCH)
            .updatedAt(Instant.EPOCH)
            .build();

    when(approvalStore.listForTask(OWNER_ID, TASK_ID)).thenReturn(List.of());
    when(outputStore.list(OWNER_ID, TASK_ID, 1L)).thenReturn(List.of(publishedView));
    when(candidateStore.list(lease)).thenReturn(List.of());
    when(artifactStore.list(lease)).thenReturn(List.of());
    when(researchStore.find(lease)).thenReturn(Optional.empty());
    when(materialStore.readMaterialIds(OWNER_ID, TASK_ID, 1L)).thenReturn(Set.of());
    when(fence.fenced(any(), any())).thenAnswer(inv -> ((Supplier<?>) inv.getArgument(1)).get());

    TaskDelivery delivery =
        new TaskDelivery(
            taskStore,
            approvalStore,
            outputStore,
            candidateStore,
            artifactStore,
            researchStore,
            materialStore,
            fence);
    RunInput input =
        RunInput.builder()
            .lease(lease)
            .goal(INITIAL_GOAL)
            .deliveryRequirements(List.of(outputReq, editReq))
            .build();
    EngineRunResult.Failed failure =
        new EngineRunResult.Failed(
            TaskBlockerCode.MODEL_EXECUTION_FAILED.getCode(), "后续编辑失败", "周报已生成");
    return delivery.assess(input, failure);
  }

  private static AgentTask baseTask(TaskStatus status) {
    return AgentTask.builder()
        .id(TASK_ID)
        .conversationId(CONVERSATION_ID)
        .ownerId(OWNER_ID)
        .goalRevision(1L)
        .fence(1L)
        .status(status)
        .goal(INITIAL_GOAL)
        .currentRunId(status == TaskStatus.RUNNING || status == TaskStatus.STOPPING ? RUN_ID : null)
        .sessionDigest(SESSION_DIGEST)
        .budgetEpoch(1)
        .workflowBacked(false)
        .hasInFlightExternalAction(false)
        .hasPendingProposals(false)
        .build();
  }

  private static void assertConflict(Runnable action) {
    assertThatThrownBy(action::run)
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
  }

  private static void assertInvalidInput(Runnable action) {
    assertThatThrownBy(action::run)
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }

  private static void assertLeaseLost(Runnable action) {
    assertThatThrownBy(action::run)
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.AGENT_LEASE_LOST));
  }
}
