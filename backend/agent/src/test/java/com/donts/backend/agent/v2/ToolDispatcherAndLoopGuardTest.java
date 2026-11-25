package com.donts.backend.agent.v2;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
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
import com.donts.backend.agent.application.execution.LoopProgressGuard;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class ToolDispatcherAndLoopGuardTest {
  /** 测试账号标识。 */
  private static final String OWNER_ID = "owner-1";

  /** 测试会话标识。 */
  private static final String CONVERSATION_ID = "conv-1";

  /** 测试任务标识。 */
  private static final String TASK_ID = "task-1";

  /** 测试运行标识。 */
  private static final String RUN_ID = "run-1";

  /** 测试会话摘要。 */
  private static final String SESSION_DIGEST = "digest-1";

  /** 测试调用标识。 */
  private static final String CALL_ID = "call-1";

  /** 测试只读工具名称。 */
  private static final String READ_TOOL = "read_item";

  /** 测试需审批工具名称。 */
  private static final String WRITE_TOOL = "write_doc";

  /** 测试参数键。 */
  private static final String PARAM_HANDLE = "handle";

  /** 测试提案标识。 */
  private static final String PROPOSAL_ID = "prop-1";

  /** 测试目标文档标识。 */
  private static final String TARGET_DOC_ID = "doc-1";

  /** 测试回执操作标识。 */
  private static final String RECEIPT_OP_ID = "op-1";

  /** 测试输入摘要一。 */
  private static final String HASH_ONE = "hash-1";

  /** 测试输入摘要二。 */
  private static final String HASH_TWO = "hash-2";

  /** 测试诊断信息一。 */
  private static final String DIAG_V1 = "revision 1 conflict";

  /** 测试诊断信息二。 */
  private static final String DIAG_V2 = "revision 2 conflict";

  /** 测试通用成功文本。 */
  private static final String OK_TEXT = "ok";

  /** 测试通用写入结果文本。 */
  private static final String FRESH_RESULT = "fresh";

  /** 测试固定时钟。 */
  private static final Clock FIXED_CLOCK =
      Clock.fixed(Instant.parse("2026-11-25T00:00:00Z"), ZoneOffset.UTC);

  /** 测试预算端口模拟对象。 */
  private TaskBudgetStore budgets;

  /** 测试执行轨迹存储模拟对象。 */
  private ExecutionHistoryStore history;

  /** 测试审批存储模拟对象。 */
  private ApprovalStore approvals;

  /** 测试实时身份校验模拟对象。 */
  private ExecutionIdentity identity;

  /** 测试防空转守卫实例。 */
  private LoopProgressGuard loopGuard;

  /** 测试默认租约。 */
  private RunLease lease;

  /** 测试默认运行控制句柄。 */
  private RunControl activeControl;

  @BeforeEach
  void setUp() {
    budgets = mock(TaskBudgetStore.class);
    history = mock(ExecutionHistoryStore.class);
    approvals = mock(ApprovalStore.class);
    identity = mock(ExecutionIdentity.class);
    loopGuard = new LoopProgressGuard();
    lease =
        RunLease.builder()
            .runId(RUN_ID)
            .taskId(TASK_ID)
            .conversationId(CONVERSATION_ID)
            .ownerId(OWNER_ID)
            .sessionDigest(SESSION_DIGEST)
            .fencing(1L)
            .goalRevision(1L)
            .build();
    activeControl = () -> true;
    when(identity.isActive(new SessionReference(OWNER_ID, SESSION_DIGEST))).thenReturn(true);
  }

  @Test
  void constructorRejectsDuplicateAndBlankToolNamesAndFiltersBySnapshot() {
    ToolHandler<String, String> first =
        stubHandler(
            READ_TOOL,
            ToolAccessMode.READ_ONLY,
            raw -> OK_TEXT,
            (in, call) -> new ToolOutcome.Succeeded<>("done", OK_TEXT, List.of(), Map.of()));
    ToolHandler<String, String> duplicate =
        stubHandler(
            " " + READ_TOOL + " ",
            ToolAccessMode.READ_ONLY,
            raw -> OK_TEXT,
            (in, call) -> new ToolOutcome.Succeeded<>("dup", "dup", List.of(), Map.of()));

    assertThatThrownBy(
            () ->
                new ToolDispatcher(
                    List.of(first, duplicate),
                    budgets,
                    history,
                    approvals,
                    loopGuard,
                    identity,
                    FIXED_CLOCK))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining(READ_TOOL);

    ToolHandler<String, String> blank =
        stubHandler(
            "   ",
            ToolAccessMode.READ_ONLY,
            raw -> OK_TEXT,
            (in, call) -> new ToolOutcome.Succeeded<>("x", "x", List.of(), Map.of()));
    assertThatThrownBy(
            () ->
                new ToolDispatcher(
                    List.of(blank), budgets, history, approvals, loopGuard, identity, FIXED_CLOCK))
        .isInstanceOf(IllegalStateException.class);

    ToolHandler<String, String> second =
        stubHandler(
            WRITE_TOOL,
            ToolAccessMode.APPROVAL_REQUIRED,
            raw -> OK_TEXT,
            (in, call) -> new ToolOutcome.Succeeded<>("w", "w", List.of(), Map.of()));
    ToolDispatcher dispatcher = dispatcher(List.of(first, second));
    CapabilitySnapshot onlyRead = snapshot(Set.of(READ_TOOL), Set.of());

    assertThat(dispatcher.registeredNames()).containsExactly(READ_TOOL, WRITE_TOOL);
    assertThat(dispatcher.handlersFor(onlyRead))
        .extracting(ToolHandler::name)
        .containsExactly(READ_TOOL);
  }

  @Test
  void dispatchDecodesArgumentsOnceViaSchemaAndRecordsBudgetAndHistory() {
    AtomicInteger decodeCount = new AtomicInteger();
    AtomicReference<DecodedQuery> capturedInput = new AtomicReference<>();
    ToolHandler<DecodedQuery, String> handler =
        stubHandler(
            READ_TOOL,
            ToolAccessMode.READ_ONLY,
            raw -> {
              decodeCount.incrementAndGet();
              Object value = raw.get(PARAM_HANDLE);
              if (!(value instanceof String text) || text.isBlank()) {
                throw new BusinessException(ErrorCode.INVALID_INPUT);
              }
              return new DecodedQuery(text.strip());
            },
            (input, call) -> {
              capturedInput.set(input);
              return new ToolOutcome.Succeeded<>("payload", "已读取 d1", List.of(), Map.of());
            });
    ToolDispatcher dispatcher = dispatcher(List.of(handler));
    CapabilitySnapshot snap = snapshot(Set.of(READ_TOOL), Set.of());

    ToolOutcome<?> outcome =
        dispatcher.dispatch(
            lease, snap, CALL_ID, READ_TOOL, Map.of(PARAM_HANDLE, " d1 "), activeControl, false);

    assertThat(decodeCount.get()).isEqualTo(1);
    assertThat(capturedInput.get()).isEqualTo(new DecodedQuery("d1"));
    assertThat(outcome).isInstanceOf(ToolOutcome.Succeeded.class);
    verify(budgets)
        .reserveTool(eq(lease), eq(READ_TOOL), eq(CALL_ID), anyString(), eq(false), eq(false));

    ArgumentCaptor<ExecutionItemDetail> detailCaptor =
        ArgumentCaptor.forClass(ExecutionItemDetail.class);
    verify(history, times(2)).toolExecution(eq(lease), detailCaptor.capture());
    List<ExecutionItemDetail> recorded = detailCaptor.getAllValues();
    assertThat(recorded.get(0).item().status()).isEqualTo(ExecutionItemStatus.RUNNING.getCode());
    assertThat(recorded.get(0).item().revision()).isEqualTo(1);
    assertThat(recorded.get(1).item().status()).isEqualTo(ExecutionItemStatus.COMPLETED.getCode());
    assertThat(recorded.get(1).item().revision()).isEqualTo(2);
    assertThat(recorded.get(1).item().id()).isEqualTo(recorded.get(0).item().id());
  }

  @Test
  void dispatchReturnsInvalidArgumentsWithoutBudgetOrInvokeWhenSchemaDecodeFails() {
    AtomicInteger invokeCount = new AtomicInteger();
    ToolHandler<String, String> handler =
        stubHandler(
            READ_TOOL,
            ToolAccessMode.READ_ONLY,
            raw -> {
              throw new IllegalArgumentException("missing handle");
            },
            (in, call) -> {
              invokeCount.incrementAndGet();
              return new ToolOutcome.Succeeded<>("never", "never", List.of(), Map.of());
            });
    ToolDispatcher dispatcher = dispatcher(List.of(handler));

    ToolOutcome<?> outcome =
        dispatcher.dispatch(
            lease,
            snapshot(Set.of(READ_TOOL), Set.of()),
            CALL_ID,
            READ_TOOL,
            Map.of(),
            activeControl,
            false);

    assertThat(invokeCount.get()).isZero();
    verifyNoInteractions(budgets);
    assertThat(outcome).isInstanceOf(ToolOutcome.Failed.class);
    ToolOutcome.Failed<?> failed = (ToolOutcome.Failed<?>) outcome;
    assertThat(failed.category()).isEqualTo(ToolFailureCategory.INVALID_ARGUMENTS);
    assertThat(failed.retryable()).isTrue();
    ArgumentCaptor<ExecutionItemDetail> detailCaptor =
        ArgumentCaptor.forClass(ExecutionItemDetail.class);
    verify(history, times(2)).toolExecution(eq(lease), detailCaptor.capture());
    assertThat(detailCaptor.getAllValues().get(1).item().status())
        .isEqualTo(ExecutionItemStatus.NEEDS_CORRECTION.getCode());
  }

  @Test
  void dispatchEnforcesLiveAuthorizationRunControlAndFrozenCapabilitySnapshot() {
    AtomicInteger invokeCount = new AtomicInteger();
    ToolHandler<String, String> handler =
        stubHandler(
            READ_TOOL,
            ToolAccessMode.READ_ONLY,
            raw -> OK_TEXT,
            (in, call) -> {
              invokeCount.incrementAndGet();
              return new ToolOutcome.Succeeded<>(OK_TEXT, OK_TEXT, List.of(), Map.of());
            });
    ToolDispatcher dispatcher = dispatcher(List.of(handler));
    CapabilitySnapshot allowed = snapshot(Set.of(READ_TOOL), Set.of());

    when(identity.isActive(new SessionReference(OWNER_ID, SESSION_DIGEST))).thenReturn(false);
    assertThatThrownBy(
            () ->
                dispatcher.dispatch(
                    lease, allowed, CALL_ID, READ_TOOL, Map.of(), activeControl, false))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.UNAUTHENTICATED));

    when(identity.isActive(new SessionReference(OWNER_ID, SESSION_DIGEST))).thenReturn(true);
    RunControl stopped = () -> false;
    assertThatThrownBy(
            () -> dispatcher.dispatch(lease, allowed, CALL_ID, READ_TOOL, Map.of(), stopped, false))
        .isInstanceOf(CancellationException.class);

    CapabilitySnapshot withoutRead = snapshot(Set.of(WRITE_TOOL), Set.of(WRITE_TOOL));
    ToolOutcome<?> outcome =
        dispatcher.dispatch(lease, withoutRead, CALL_ID, READ_TOOL, Map.of(), activeControl, false);
    assertThat(outcome).isInstanceOf(ToolOutcome.Failed.class);
    ToolOutcome.Failed<?> denied = (ToolOutcome.Failed<?>) outcome;
    assertThat(denied.category()).isEqualTo(ToolFailureCategory.PERMISSION_DENIED);
    assertThat(denied.code()).isEqualTo("tool_not_authorized");
    assertThat(denied.retryable()).isFalse();
    assertThat(invokeCount.get()).isZero();
    verifyNoInteractions(budgets, history);
  }

  @Test
  void dispatchReplaysAppliedApprovalReceiptWithoutReinvokingHandler() {
    AtomicInteger decodeCount = new AtomicInteger();
    AtomicInteger invokeCount = new AtomicInteger();
    ToolHandler<String, String> writeHandler =
        stubHandler(
            WRITE_TOOL,
            ToolAccessMode.APPROVAL_REQUIRED,
            raw -> {
              decodeCount.incrementAndGet();
              return "decoded";
            },
            (in, call) -> {
              invokeCount.incrementAndGet();
              return new ToolOutcome.Succeeded<>(FRESH_RESULT, FRESH_RESULT, List.of(), Map.of());
            });
    OperationReceipt cachedReceipt =
        OperationReceipt.builder()
            .action("document_edit")
            .targetId(TARGET_DOC_ID)
            .operationId(RECEIPT_OP_ID)
            .revision(5L)
            .resultHash("sha-applied")
            .changedBlockIds(List.of("b1"))
            .build();
    ProposalSummary appliedProposal =
        ProposalSummary.builder()
            .id(PROPOSAL_ID)
            .taskId(TASK_ID)
            .kind(ProposalKind.DOCUMENT_EDIT.getCode())
            .targetId(TARGET_DOC_ID)
            .baseRevision(4L)
            .goalRevision(1L)
            .summary("更新正文段落")
            .digest("digest-prop")
            .status(ProposalStatus.APPLIED.getCode())
            .receipt(cachedReceipt)
            .build();
    when(approvals.byCall(OWNER_ID, TASK_ID, 1L, CALL_ID)).thenReturn(Optional.of(appliedProposal));

    ToolDispatcher dispatcher = dispatcher(List.of(writeHandler));
    CapabilitySnapshot snap = snapshot(Set.of(WRITE_TOOL), Set.of(WRITE_TOOL));

    ToolOutcome<?> outcome =
        dispatcher.dispatch(lease, snap, CALL_ID, WRITE_TOOL, Map.of(), activeControl, true);

    assertThat(decodeCount.get()).isZero();
    assertThat(invokeCount.get()).isZero();
    verifyNoInteractions(budgets, history);
    assertThat(outcome).isInstanceOf(ToolOutcome.Succeeded.class);
    ToolOutcome.Succeeded<?> replayed = (ToolOutcome.Succeeded<?>) outcome;
    assertThat(replayed.value()).isEqualTo(cachedReceipt);
    assertThat(replayed.metadata()).containsEntry("replayed", true);
    assertThat(replayed.metadata()).containsEntry("proposalId", PROPOSAL_ID);
    assertThat(replayed.metadata()).containsEntry("operationId", RECEIPT_OP_ID);
    assertThat(replayed.refs())
        .containsExactly(
            new ProposalRef(PROPOSAL_ID, ProposalKind.DOCUMENT_EDIT.getCode(), TARGET_DOC_ID));
  }

  @Test
  void dispatchInterceptsUnknownAndExecutingProposalsToPreventDuplicateSideEffects() {
    AtomicInteger invokeCount = new AtomicInteger();
    ToolHandler<String, String> writeHandler =
        stubHandler(
            WRITE_TOOL,
            ToolAccessMode.APPROVAL_REQUIRED,
            raw -> "decoded",
            (in, call) -> {
              invokeCount.incrementAndGet();
              return new ToolOutcome.Succeeded<>(FRESH_RESULT, FRESH_RESULT, List.of(), Map.of());
            });
    ToolDispatcher dispatcher = dispatcher(List.of(writeHandler));
    CapabilitySnapshot snap = snapshot(Set.of(WRITE_TOOL), Set.of(WRITE_TOOL));

    for (ProposalStatus status : List.of(ProposalStatus.UNKNOWN, ProposalStatus.EXECUTING)) {
      ProposalSummary inFlight =
          ProposalSummary.builder()
              .id(PROPOSAL_ID)
              .taskId(TASK_ID)
              .kind(ProposalKind.MCP_ACTION.getCode())
              .targetId("conn-1")
              .baseRevision(0L)
              .goalRevision(1L)
              .summary("触发远端写入")
              .digest("digest-ext")
              .status(status.getCode())
              .build();
      when(approvals.byCall(OWNER_ID, TASK_ID, 1L, CALL_ID)).thenReturn(Optional.of(inFlight));

      ToolOutcome<?> outcome =
          dispatcher.dispatch(lease, snap, CALL_ID, WRITE_TOOL, Map.of(), activeControl, true);

      assertThat(outcome).isInstanceOf(ToolOutcome.OutcomeUnknown.class);
      ToolOutcome.OutcomeUnknown<?> unknown = (ToolOutcome.OutcomeUnknown<?>) outcome;
      assertThat(unknown.callId()).isEqualTo(CALL_ID);
      assertThat(unknown.operationId()).isEqualTo(PROPOSAL_ID);
      assertThat(unknown.targetRef())
          .isEqualTo(new ProposalRef(PROPOSAL_ID, ProposalKind.MCP_ACTION.getCode(), "conn-1"));
    }

    ProposalSummary pending =
        ProposalSummary.builder()
            .id(PROPOSAL_ID)
            .taskId(TASK_ID)
            .kind(ProposalKind.DOCUMENT_EDIT.getCode())
            .targetId(TARGET_DOC_ID)
            .baseRevision(1L)
            .goalRevision(1L)
            .summary("等待用户确认")
            .digest("digest-p")
            .status(ProposalStatus.PENDING.getCode())
            .build();
    when(approvals.byCall(OWNER_ID, TASK_ID, 1L, CALL_ID)).thenReturn(Optional.of(pending));
    ToolOutcome<?> awaiting =
        dispatcher.dispatch(lease, snap, CALL_ID, WRITE_TOOL, Map.of(), activeControl, true);
    assertThat(awaiting).isInstanceOf(ToolOutcome.AwaitingDecision.class);
    ToolOutcome.AwaitingDecision<?> decision = (ToolOutcome.AwaitingDecision<?>) awaiting;
    assertThat(decision.proposalId()).isEqualTo(PROPOSAL_ID);

    assertThat(invokeCount.get()).isZero();
    verifyNoInteractions(budgets, history);
  }

  @Test
  void draftExecutionHistoryRedactsInputAndOutputWithoutChangingTheResult() {
    String token = "session-credential-canary";
    Map<String, Object> arguments = Map.of("title", "草稿", "body", "Authorization: Bearer " + token);
    Map<String, Object> result = Map.of("status", "ready", "credential", token);
    ToolHandler<Map<String, Object>, Map<String, Object>> handler =
        stubHandler(
            WRITE_TOOL,
            ToolAccessMode.DRAFT_MUTATION,
            raw -> raw,
            (input, call) -> new ToolOutcome.Succeeded<>(result, null, List.of(), Map.of()));
    ToolDispatcher dispatcher = dispatcher(List.of(handler));

    ToolOutcome<?> outcome =
        dispatcher.dispatch(
            lease,
            snapshot(Set.of(WRITE_TOOL), Set.of()),
            CALL_ID,
            WRITE_TOOL,
            arguments,
            activeControl,
            false);

    assertThat(outcome)
        .isInstanceOfSatisfying(
            ToolOutcome.Succeeded.class, success -> assertThat(success.value()).isEqualTo(result));
    var detail = ArgumentCaptor.forClass(ExecutionItemDetail.class);
    verify(history, times(2)).toolExecution(eq(lease), detail.capture());
    assertThat(detail.getAllValues())
        .allSatisfy(
            item -> {
              assertThat(item.toString()).doesNotContain(token);
              assertThat(item.item().preview()).isEqualTo("草稿");
            });
  }

  @Test
  void dispatchReturnsBudgetExhaustedWithoutInvokingHandler() {
    AtomicInteger invokeCount = new AtomicInteger();
    ToolHandler<String, String> handler =
        stubHandler(
            READ_TOOL,
            ToolAccessMode.READ_ONLY,
            raw -> OK_TEXT,
            (in, call) -> {
              invokeCount.incrementAndGet();
              return new ToolOutcome.Succeeded<>(OK_TEXT, OK_TEXT, List.of(), Map.of());
            });
    doThrow(new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED))
        .when(budgets)
        .reserveTool(any(), anyString(), anyString(), anyString(), anyBoolean(), anyBoolean());

    ToolDispatcher dispatcher = dispatcher(List.of(handler));
    ToolOutcome<?> outcome =
        dispatcher.dispatch(
            lease,
            snapshot(Set.of(READ_TOOL), Set.of()),
            CALL_ID,
            READ_TOOL,
            Map.of(PARAM_HANDLE, "d1"),
            activeControl,
            false);

    assertThat(invokeCount.get()).isZero();
    assertThat(outcome).isInstanceOf(ToolOutcome.Failed.class);
    ToolOutcome.Failed<?> failed = (ToolOutcome.Failed<?>) outcome;
    assertThat(failed.category()).isEqualTo(ToolFailureCategory.BUDGET_EXHAUSTED);
    assertThat(failed.code()).isEqualTo(ErrorCode.AGENT_BUDGET_EXHAUSTED.getCode());
    assertThat(failed.retryable()).isFalse();
    verify(history, times(2)).toolExecution(eq(lease), any());
  }

  @Test
  void dispatchTriggersNoProgressStoppedAfterRepeatedIdenticalFailures() {
    ToolHandler<String, String> flaky =
        stubHandler(
            READ_TOOL,
            ToolAccessMode.READ_ONLY,
            raw -> OK_TEXT,
            (in, call) ->
                new ToolOutcome.Failed<>(
                    ToolFailureCategory.TRANSIENT_IO, "upstream_timeout", "上游读取超时", true, "稍后重试"));
    ToolDispatcher dispatcher = dispatcher(List.of(flaky));
    CapabilitySnapshot snap = snapshot(Set.of(READ_TOOL), Set.of());
    Map<String, Object> args = Map.of(PARAM_HANDLE, "m1");

    ToolOutcome<?> first =
        dispatcher.dispatch(lease, snap, "call-a", READ_TOOL, args, activeControl, false);
    ToolOutcome<?> second =
        dispatcher.dispatch(lease, snap, "call-b", READ_TOOL, args, activeControl, false);
    ToolOutcome<?> third =
        dispatcher.dispatch(lease, snap, "call-c", READ_TOOL, args, activeControl, false);

    assertThat(((ToolOutcome.Failed<?>) first).category())
        .isEqualTo(ToolFailureCategory.TRANSIENT_IO);
    assertThat(((ToolOutcome.Failed<?>) second).category())
        .isEqualTo(ToolFailureCategory.TRANSIENT_IO);
    assertThat(third).isInstanceOf(ToolOutcome.Failed.class);
    ToolOutcome.Failed<?> stopped = (ToolOutcome.Failed<?>) third;
    assertThat(stopped.category()).isEqualTo(ToolFailureCategory.NO_PROGRESS);
    assertThat(stopped.code()).isEqualTo(TaskBlockerCode.NO_PROGRESS_STOPPED.getCode());
    assertThat(stopped.retryable()).isFalse();
    verify(budgets, times(3))
        .reserveTool(eq(lease), eq(READ_TOOL), anyString(), anyString(), eq(false), eq(false));
    verify(budgets, never())
        .reserveTool(
            eq(lease), eq(WRITE_TOOL), anyString(), anyString(), anyBoolean(), anyBoolean());
  }

  @Test
  void loopProgressGuardResetsWhenNewMaterialChangedArgumentsOrTargetVersionArrives() {
    assertThat(recordStaleFailure(lease, HASH_ONE, DIAG_V1)).isFalse();
    assertThat(recordStaleFailure(lease, HASH_ONE, DIAG_V1)).isFalse();

    // 变更参数摘要（HASH_TWO）形成新签名，不触发停止。
    assertThat(recordStaleFailure(lease, HASH_TWO, DIAG_V1)).isFalse();
    // 目标版本/诊断变化（DIAG_V2）形成新签名，不触发停止。
    assertThat(recordStaleFailure(lease, HASH_ONE, DIAG_V2)).isFalse();
    // 任务目标修订递增（goalRevision=2）独立隔离计数，不触发停止。
    RunLease rev2Lease = lease.toBuilder().goalRevision(2L).build();
    assertThat(recordStaleFailure(rev2Lease, HASH_ONE, DIAG_V1)).isFalse();

    // 原签名第 3 次连续失败命中 NO_PROGRESS 阈值。
    assertThat(recordStaleFailure(lease, HASH_ONE, DIAG_V1)).isTrue();

    // 读到新材料或依赖恢复后通过 recordSuccess 重置计数，允许重新尝试原签名。
    loopGuard.recordSuccess(lease, "open_reference", "m2");
    assertThat(recordStaleFailure(lease, HASH_ONE, DIAG_V1)).isFalse();
    assertThat(recordStaleFailure(lease, HASH_ONE, DIAG_V1)).isFalse();

    // 新证据到达时显式调用 resetForNewEvidence 再次清空计数，允许继续重试。
    loopGuard.resetForNewEvidence(lease);
    assertThat(recordStaleFailure(lease, HASH_ONE, DIAG_V1)).isFalse();

    loopGuard.clearRun(TASK_ID, 1L);
    assertThat(recordStaleFailure(lease, HASH_ONE, DIAG_V1)).isFalse();
  }

  private boolean recordStaleFailure(RunLease runLease, String inputHash, String diagnostic) {
    return loopGuard.recordFailure(
        runLease,
        READ_TOOL,
        TARGET_DOC_ID,
        inputHash,
        ToolFailureCategory.STALE_VERSION,
        diagnostic);
  }

  private ToolDispatcher dispatcher(List<ToolHandler<?, ?>> handlers) {
    return new ToolDispatcher(
        handlers, budgets, history, approvals, loopGuard, identity, FIXED_CLOCK);
  }

  private static CapabilitySnapshot snapshot(Set<String> tools, Set<String> askTools) {
    return CapabilitySnapshot.builder()
        .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
        .taskId(TASK_ID)
        .admissionGoalRevision(1L)
        .toolNames(tools)
        .askToolNames(askTools)
        .artifactKinds(Set.of())
        .mcpScopes(List.of())
        .skills(List.of())
        .sandboxEnabled(false)
        .executionInputs(ExecutionInputs.empty())
        .build();
  }

  private static <I, O> ToolHandler<I, O> stubHandler(
      String name, ToolAccessMode mode, Decoder<I> decoder, Invoker<I, O> invoker) {
    ToolInputSchema<I> schema =
        new ToolInputSchema<>() {
          @Override
          public Map<String, Object> jsonSchema() {
            return Map.of("type", "object");
          }

          @Override
          public I decode(Map<String, Object> rawArguments) {
            return decoder.decode(rawArguments);
          }
        };
    return new ToolHandler<>() {
      @Override
      public String name() {
        return name;
      }

      @Override
      public String description() {
        return "test-tool";
      }

      @Override
      public ToolInputSchema<I> schema(boolean sandboxEnabled) {
        return schema;
      }

      @Override
      public ToolAccessMode accessMode() {
        return mode;
      }

      @Override
      public ToolOutcome<O> invoke(I input, ToolCall call) {
        return invoker.invoke(input, call);
      }
    };
  }

  /**
   * 测试强类型解码后的查询入参。
   *
   * @param handle 规范化句柄
   */
  private record DecodedQuery(String handle) {}

  /**
   * 测试解码函数接口。
   *
   * @param <I> 解码目标类型
   */
  @FunctionalInterface
  private interface Decoder<I> {
    I decode(Map<String, Object> rawArguments);
  }

  /**
   * 测试执行函数接口。
   *
   * @param <I> 入参类型
   * @param <O> 返回类型
   */
  @FunctionalInterface
  private interface Invoker<I, O> {
    ToolOutcome<O> invoke(I input, ToolCall call);
  }
}
