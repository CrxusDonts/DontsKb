package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.CALLS_REAL_METHODS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.ProposalDecisions;
import com.donts.backend.agent.application.approval.dto.AutoApplyDocumentResult;
import com.donts.backend.agent.application.approval.dto.CaptureNoteContent;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.DocumentCreateContent;
import com.donts.backend.agent.application.approval.dto.DocumentEditContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.capture.port.CaptureGrantStore;
import com.donts.backend.agent.application.content.artifact.port.DocumentArtifactStore;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.engine.AgentScopeEngine;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentTool;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPromptComposer;
import com.donts.backend.agent.infrastructure.persistence.execution.ExecutionItemRow;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.capture.api.CaptureAgentApi.Note;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi.EditReceipt;
import com.donts.backend.knowledge.api.KnowledgeEditApi.PreparedEdit;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import io.agentscope.core.event.RequireExternalExecutionEvent;
import io.agentscope.core.event.RequireUserConfirmEvent;
import io.agentscope.core.message.ToolUseBlock;
import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.test.util.ReflectionTestUtils;

class BypassApprovalTest {
  private static final RunLease LEASE =
      new RunLease("run-1", "task-1", "conv-1", "owner-1", "sess-1", 1L, 1L);

  private static TaskFence directFence() {
    return new TaskFence() {
      @Override
      public <T> T fenced(RunLease lease, Supplier<T> action) {
        return action.get();
      }

      @Override
      public void assertActive(RunLease lease) {}
    };
  }

  private static ProposalSummary proposalSummary(String id, String kind, long baseRevision) {
    return ProposalSummary.builder()
        .id(id)
        .taskId(LEASE.taskId())
        .kind(kind)
        .targetId("target-" + id)
        .baseRevision(baseRevision)
        .goalRevision(LEASE.goalRevision())
        .summary("摘要 " + id)
        .digest("digest-" + id)
        .status(ProposalStatus.PENDING.getCode())
        .expiresAt(Instant.now().plusSeconds(300))
        .build();
  }

  @Test
  void autoApplyDocumentHandlesCreateEditAndRevisionConflictWithoutBlockingTask() {
    var approvals = mock(ApprovalStore.class);
    var external = mock(ExternalActionStore.class);
    var knowledge = mock(KnowledgeApi.class);
    var edits = mock(KnowledgeEditApi.class);
    var captures = mock(CaptureAgentApi.class);
    var captureGrants = mock(CaptureGrantStore.class);
    var artifacts = mock(DocumentArtifactStore.class);
    var identity = mock(ExecutionIdentity.class);
    when(identity.isActive(new SessionReference("owner-1", "sess-1"))).thenReturn(true);

    ProposalDecisions decisions =
        new ProposalDecisions(
            approvals,
            external,
            knowledge,
            edits,
            captures,
            captureGrants,
            artifacts,
            identity,
            directFence());

    // 1. 新建文档自动应用
    ProposalSummary createSummary =
        proposalSummary("prop-create", ProposalKind.DOCUMENT_CREATE.getCode(), 0L);
    String opCreate = UUID.randomUUID().toString();
    CreateProposalContent createPayload = new CreateProposalContent(opCreate, "新文章", "# 新文章");
    var emptyDoc = createPayload.content();
    when(approvals.inspect("owner-1", "prop-create")).thenReturn(createSummary);
    when(approvals.readContent("owner-1", "prop-create"))
        .thenReturn(new DocumentCreateContent(createPayload));
    when(knowledge.createDocument("owner-1", opCreate, "新文章", emptyDoc, null, null))
        .thenReturn(
            new DocumentSnapshot("doc-created", "新文章", emptyDoc, 1L, Instant.now(), List.of()));

    assertThat(decisions.autoApplyDocument(LEASE, "prop-create"))
        .isEqualTo(AutoApplyDocumentResult.APPLIED);
    verify(artifacts).bind("owner-1", "prop-create");
    verify(approvals).markAutoApplied(eq("prop-create"), any(OperationReceipt.class));
    verify(approvals).appendTaskEvent("owner-1", "task-1", ConversationEventKind.RESULT);

    // 2. 编辑文档自动应用（匹配 baseRevision）
    ProposalSummary editSummary =
        proposalSummary("prop-edit", ProposalKind.DOCUMENT_EDIT.getCode(), 2L);
    PreparedEdit prepared = mock(PreparedEdit.class);
    ContentEditPreview preview = mock(ContentEditPreview.class);
    when(prepared.preview()).thenReturn(preview);
    when(preview.digest()).thenReturn("preview-digest");
    when(preview.changedBlockIds()).thenReturn(List.of("b1"));
    ContentEditPlan plan = mock(ContentEditPlan.class);
    DocumentEditContent editContent =
        new DocumentEditContent("doc-1", new EditProposalContent(plan, prepared));
    EditReceipt receipt = mock(EditReceipt.class);
    when(receipt.documentId()).thenReturn("doc-1");
    when(receipt.operationId()).thenReturn("op-edit");
    when(receipt.revision()).thenReturn(3L);
    when(receipt.resultHash()).thenReturn("h1");
    when(receipt.changedBlockIds()).thenReturn(List.of("b1"));
    when(approvals.inspect("owner-1", "prop-edit")).thenReturn(editSummary);
    when(approvals.readContent("owner-1", "prop-edit")).thenReturn(editContent);
    when(edits.currentRevision("owner-1", "doc-1", 2L)).thenReturn(true);
    when(edits.commit(eq("owner-1"), eq("doc-1"), any())).thenReturn(receipt);

    assertThat(decisions.autoApplyDocument(LEASE, "prop-edit"))
        .isEqualTo(AutoApplyDocumentResult.APPLIED);
    verify(approvals).markAutoApplied(eq("prop-edit"), any(OperationReceipt.class));

    // 3. 修订冲突仅标记提案 CONFLICTED 并作废挂起提案，不直接调用 blockTask
    ProposalSummary conflictSummary =
        proposalSummary("prop-conflict", ProposalKind.DOCUMENT_EDIT.getCode(), 2L);
    when(approvals.inspect("owner-1", "prop-conflict")).thenReturn(conflictSummary);
    when(approvals.readContent("owner-1", "prop-conflict")).thenReturn(editContent);
    when(edits.currentRevision("owner-1", "doc-1", 2L)).thenReturn(false);

    assertThat(decisions.autoApplyDocument(LEASE, "prop-conflict"))
        .isEqualTo(AutoApplyDocumentResult.CONFLICTED);
    verify(approvals).markResolved("prop-conflict", ProposalStatus.CONFLICTED, null, null);
    verify(approvals).invalidatePending("task-1", ProposalStatus.CANCELLED);
    verify(approvals, never()).blockTask(anyString(), anyString(), anyString(), any());
  }

  @Test
  void autoCaptureInBypassSkipsGrantsAndChecksSession() {
    var approvals = mock(ApprovalStore.class);
    var external = mock(ExternalActionStore.class);
    var knowledge = mock(KnowledgeApi.class);
    var edits = mock(KnowledgeEditApi.class);
    var captures = mock(CaptureAgentApi.class);
    var captureGrants = mock(CaptureGrantStore.class);
    var artifacts = mock(DocumentArtifactStore.class);
    var identity = mock(ExecutionIdentity.class);

    ProposalDecisions decisions =
        new ProposalDecisions(
            approvals,
            external,
            knowledge,
            edits,
            captures,
            captureGrants,
            artifacts,
            identity,
            directFence());

    ProposalSummary summary = proposalSummary("prop-cap", ProposalKind.CAPTURE_NOTE.getCode(), 0L);
    when(approvals.inspect("owner-1", "prop-cap")).thenReturn(summary);
    when(approvals.readContent("owner-1", "prop-cap"))
        .thenReturn(new CaptureNoteContent(new Note("灵感", "内容")));
    when(identity.isActive(new SessionReference("owner-1", "sess-1")))
        .thenReturn(true)
        .thenReturn(false);
    when(captures.createNote("owner-1", "prop-cap", new Note("灵感", "内容")))
        .thenReturn(
            new CaptureAgentApi.Snapshot(
                "cap-1", "note", "灵感", 1L, "text", "内容", null, null, null, List.of(), List.of()));

    assertThat(decisions.autoCapture(LEASE, "prop-cap", true)).isTrue();
    verify(captureGrants, never()).lockActive(any());
    verify(approvals).markAutoApplied(eq("prop-cap"), any(OperationReceipt.class));

    assertThatThrownBy(() -> decisions.autoCapture(LEASE, "prop-cap", true))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.UNAUTHENTICATED);
  }

  @Test
  void executionItemRowProjectsBypassPreviewAndPromptIncludesBypassOnlyWhenEnabled() {
    ExecutionItem base =
        ExecutionItem.builder()
            .id("item-1")
            .taskId("task-1")
            .callId("call-1")
            .kind("tool")
            .name("prepare_connection_action")
            .status("running")
            .preview("conn-1")
            .revision(1)
            .build();
    ExecutionItemDetail baseDetail = new ExecutionItemDetail(base, "{}", "", false, false);
    String summaryJson = JsonUtils.toJson(base);
    String detailJson = JsonUtils.toJson(baseDetail);

    ExecutionItemRow executingRow =
        new ExecutionItemRow(summaryJson, detailJson, true, "executing", null, true);
    assertThat(executingRow.item().outputPreview()).isEqualTo("已自动批准，执行中（Bypass）");
    assertThat(executingRow.detail().output()).contains("\"autoApproved\":true");

    String receiptJson =
        JsonUtils.toJson(
            OperationReceipt.builder()
                .action("mcp_action")
                .targetId("conn-1")
                .operationId("op-1")
                .revision(1L)
                .resultHash("hash")
                .changedBlockIds(List.of())
                .build());
    ExecutionItemRow appliedRow =
        new ExecutionItemRow(summaryJson, detailJson, false, "applied", receiptJson, true);
    assertThat(appliedRow.item().outputPreview()).isEqualTo("已自动应用（Bypass）");

    CapabilitySnapshot baseCaps =
        PromptFixtures.snapshot(Set.of(), false, false, false).toBuilder()
            .approvalMode(ApprovalMode.DEFAULT)
            .build();
    assertThat(AgentPromptComposer.compose(baseCaps))
        .doesNotContain(AgentPrompt.APPROVAL_BYPASS.text());
    assertThat(
            AgentPromptComposer.compose(
                baseCaps.toBuilder().approvalMode(ApprovalMode.BYPASS).build()))
        .endsWith(AgentPrompt.APPROVAL_BYPASS.text());
  }

  @Test
  void engineBypassResetsExternalPhasesMarksMcpKeepsAskAndStopsOnConflict() throws Exception {
    // 1. advanceExternalPhases 在每次模型调用后清零，避免多轮 Bypass 写入误触发上限
    Method advance =
        AgentScopeEngine.class.getDeclaredMethod(
            "advanceExternalPhases",
            int.class,
            Class.forName(
                "com.donts.backend.agent.infrastructure.engine.AgentScopeEngine$StreamResult"));
    advance.setAccessible(true);
    Class<?> streamResultClass = advance.getParameterTypes()[1];
    Constructor<?> ctor =
        streamResultClass.getDeclaredConstructor(
            String.class,
            EngineRunResult.class,
            boolean.class,
            boolean.class,
            RuntimeException.class);
    ctor.setAccessible(true);
    int phases = 0;
    for (int i = 0; i < 4; i++) {
      Object turn = ctor.newInstance(null, null, true, true, null);
      phases = (int) advance.invoke(null, phases, turn);
      assertThat(phases).isEqualTo(1);
    }

    // 2. prepareApproval 在 Bypass 下保留 ask_user / request_mcp_access 暂停，标记 mcp_action，遇文档冲突即失败
    AgentScopeEngine engine = mock(AgentScopeEngine.class, CALLS_REAL_METHODS);
    McpActionTools actionTools = mock(McpActionTools.class);
    CaptureTools captureTools = mock(CaptureTools.class);
    ToolDispatcher dispatcher = mock(ToolDispatcher.class);
    ApprovalService approvalService = mock(ApprovalService.class);
    ExternalActionStore externalActions = mock(ExternalActionStore.class);
    ReflectionTestUtils.setField(engine, "actionTools", actionTools);
    ReflectionTestUtils.setField(engine, "captureTools", captureTools);
    ReflectionTestUtils.setField(engine, "toolDispatcher", dispatcher);
    @SuppressWarnings("unchecked")
    ObjectProvider<ApprovalService> approvalProvider = mock(ObjectProvider.class);
    when(approvalProvider.getIfAvailable()).thenReturn(approvalService);
    @SuppressWarnings("unchecked")
    ObjectProvider<ExternalActionStore> actionProvider = mock(ObjectProvider.class);
    when(actionProvider.getIfAvailable()).thenReturn(externalActions);
    ReflectionTestUtils.setField(engine, "approvalService", approvalProvider);
    ReflectionTestUtils.setField(engine, "externalActions", actionProvider);

    Method prepareApproval =
        AgentScopeEngine.class.getDeclaredMethod(
            "prepareApproval",
            RequireUserConfirmEvent.class,
            RunInput.class,
            RunControl.class,
            AtomicReference.class,
            AtomicBoolean.class);
    prepareApproval.setAccessible(true);
    Method handleExternal =
        AgentScopeEngine.class.getDeclaredMethod(
            "handleExternalExecution",
            RequireExternalExecutionEvent.class,
            RunLease.class,
            AtomicReference.class,
            AtomicBoolean.class);
    handleExternal.setAccessible(true);

    CapabilitySnapshot bypassCaps =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId(LEASE.taskId())
            .admissionGoalRevision(LEASE.goalRevision())
            .toolNames(
                Set.of(
                    DocumentTool.REQUEST.getCode(),
                    McpActionTools.PREPARE,
                    McpActionTools.REQUEST_ACCESS))
            .askToolNames(
                Set.of(
                    DocumentTool.REQUEST.getCode(),
                    McpActionTools.PREPARE,
                    McpActionTools.REQUEST_ACCESS))
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(false)
            .executionInputs(ExecutionInputs.empty())
            .approvalMode(ApprovalMode.BYPASS)
            .build();
    RunInput bypassInput =
        RunInput.builder().lease(LEASE).goal("多步写作").capabilities(bypassCaps).build();
    RunControl control = () -> true;

    // 2a. prepare_connection_action 标记 autoApproved 且暂停交由 MybatisTaskStore.finish() 入队
    ToolUseBlock mcpPrepareCall =
        ToolUseBlock.builder().id("c-mcp").name(McpActionTools.PREPARE).input(Map.of()).build();
    ProposalSummary mcpSummary = proposalSummary("p-mcp", ProposalKind.MCP_ACTION.getCode(), 0L);
    when(actionTools.prepare(LEASE, mcpPrepareCall)).thenReturn(mcpSummary);
    AtomicReference<EngineRunResult> stopped = new AtomicReference<>();
    AtomicBoolean external = new AtomicBoolean();
    ReflectionTestUtils.invokeMethod(
        engine,
        "prepareApproval",
        new RequireUserConfirmEvent("agent", List.of(mcpPrepareCall)),
        bypassInput,
        control,
        stopped,
        external);
    verify(externalActions).markAutoApproved(LEASE, "p-mcp");
    assertThat(stopped.get()).isInstanceOf(EngineRunResult.PausedForDecision.class);

    // 2b. request_mcp_access 仍暂停，不调用 markAutoApproved
    ToolUseBlock mcpAccessCall =
        ToolUseBlock.builder()
            .id("c-acc")
            .name(McpActionTools.REQUEST_ACCESS)
            .input(Map.of())
            .build();
    ProposalSummary accSummary = proposalSummary("p-acc", ProposalKind.MCP_ACCESS.getCode(), 0L);
    when(actionTools.requestAccess(LEASE, mcpAccessCall)).thenReturn(accSummary);
    AtomicReference<EngineRunResult> accStopped = new AtomicReference<>();
    prepareApproval.invoke(
        engine,
        new RequireUserConfirmEvent("agent", List.of(mcpAccessCall)),
        bypassInput,
        control,
        accStopped,
        new AtomicBoolean());
    verify(externalActions, never()).markAutoApproved(LEASE, "p-acc");
    assertThat(accStopped.get()).isInstanceOf(EngineRunResult.PausedForDecision.class);

    // 2c. 文档写入在 Bypass 下遇 CONFLICTED 直接产生 Failed("revision_conflict") 并阻断后续 tool call
    ToolUseBlock docCall =
        ToolUseBlock.builder()
            .id("c-doc")
            .name(DocumentTool.REQUEST.getCode())
            .input(Map.of())
            .build();
    ToolUseBlock tailCall =
        ToolUseBlock.builder().id("c-tail").name(CaptureTools.CREATE).input(Map.of()).build();
    when(dispatcher.dispatch(
            LEASE, bypassCaps, "c-doc", DocumentTool.REQUEST.getCode(), Map.of(), control, false))
        .thenReturn(
            new ToolOutcome.AwaitingDecision<>(
                "c-doc", "p-doc", ProposalKind.DOCUMENT_EDIT.getCode(), "修改"));
    when(approvalService.tryAutoApplyDocument(LEASE, "p-doc"))
        .thenReturn(AutoApplyDocumentResult.CONFLICTED);
    AtomicReference<EngineRunResult> docStopped = new AtomicReference<>();
    prepareApproval.invoke(
        engine,
        new RequireUserConfirmEvent("agent", List.of(docCall, tailCall)),
        bypassInput,
        control,
        docStopped,
        new AtomicBoolean());
    assertThat(docStopped.get()).isInstanceOf(EngineRunResult.Failed.class);
    assertThat(((EngineRunResult.Failed) docStopped.get()).blockerCode())
        .isEqualTo("revision_conflict");
    verify(captureTools, never()).prepareForDecision(any(), any(), any());

    // 2d. ask_user 即使在 Bypass 下仍暂停
    com.donts.backend.agent.infrastructure.engine.approval.UserInputTools userInputTools =
        mock(com.donts.backend.agent.infrastructure.engine.approval.UserInputTools.class);
    ReflectionTestUtils.setField(engine, "userInputTools", userInputTools);
    ToolUseBlock askCall =
        ToolUseBlock.builder().id("c-ask").name("ask_user").input(Map.of()).build();
    when(userInputTools.needsUserResponse(LEASE, askCall)).thenReturn(true);
    when(userInputTools.findProposal(LEASE, "c-ask"))
        .thenReturn(Optional.of(proposalSummary("p-ask", ProposalKind.USER_INPUT.getCode(), 0L)));
    AtomicReference<EngineRunResult> askStopped = new AtomicReference<>();
    handleExternal.invoke(
        engine,
        new RequireExternalExecutionEvent("agent", List.of(askCall)),
        LEASE,
        askStopped,
        new AtomicBoolean());
    assertThat(askStopped.get()).isInstanceOf(EngineRunResult.PausedForDecision.class);
  }
}
