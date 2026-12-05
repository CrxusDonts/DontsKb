package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.ProposalDecisions;
import com.donts.backend.agent.application.approval.dto.McpActionProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalDetail;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.execution.LoopProgressGuard;
import com.donts.backend.agent.application.execution.ToolTracePreview;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.Reason;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolCatalog;
import com.donts.backend.agent.domain.task.model.AgentToolMetadata;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.TaskBlockerCatalog;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.model.ToolCategory;
import com.donts.backend.agent.infrastructure.engine.AgentTool;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.execution.ExecutionHistoryMapper;
import com.donts.backend.agent.infrastructure.persistence.execution.ExecutionItemRow;
import com.donts.backend.agent.infrastructure.persistence.execution.MybatisExecutionHistoryStore;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMetaRow;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxSessionSpec;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.ToolResultEndEvent;
import io.agentscope.core.event.ToolResultTextDeltaEvent;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ActingInput;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class AgentSemanticContractsAndReliabilityTest {
  @Test
  void toolCatalogCoversEveryAgentToolMaintains21BatchableToolsAndSupportsPrefixesAndFallback() {
    for (AgentTool tool : AgentTool.values()) {
      assertThat(AgentToolCatalog.find(tool.getCode()))
          .as("AgentToolCatalog 必须登记全部引擎工具：%s", tool.getCode())
          .isPresent()
          .get()
          .satisfies(
              meta -> {
                assertThat(meta.displayLabel()).isNotBlank();
                assertThat(meta.category()).isNotNull();
              });
    }
    assertThat(AgentToolCatalog.find(AgentToolCatalog.PLAN_ENTER)).isPresent();
    assertThat(AgentToolCatalog.find(AgentToolCatalog.PLAN_WRITE)).isPresent();
    assertThat(AgentToolCatalog.find(AgentToolCatalog.CONTEXT_COMPACTION)).isPresent();

    long batchableCount =
        AgentToolCatalog.all().values().stream().filter(AgentToolMetadata::batchable).count();
    assertThat(batchableCount).isEqualTo(13L);

    assertThat(AgentToolCatalog.resolve("preparing:" + AgentToolNames.READ_FILE).displayLabel())
        .isEqualTo("读取代码文件");
    assertThat(AgentToolCatalog.resolve("mcp_linear_issue").category()).isEqualTo(ToolCategory.MCP);
    assertThat(AgentToolCatalog.resolve("unknown_custom_tool").category())
        .isEqualTo(ToolCategory.OTHER);
  }

  @Test
  void blockerCatalogCoversEveryTaskBlockerCodeAndTaskViewDerivesBlockerMessage() {
    for (TaskBlockerCode code : TaskBlockerCode.values()) {
      assertThat(TaskBlockerCatalog.messageFor(code.getCode()))
          .as("TaskBlockerCatalog 必须覆盖全部枚举阻塞码：%s", code.getCode())
          .isNotBlank();
    }
    assertThat(TaskBlockerCatalog.messageFor("sandbox_owner_busy")).isNotBlank();
    assertThat(TaskBlockerCatalog.messageFor("revision_conflict")).isNotBlank();
    assertThat(TaskBlockerCatalog.messageFor("unknown_unmapped_code")).isNull();

    TaskView blocked =
        TaskView.builder()
            .id("t-1")
            .conversationId("c-1")
            .goal("测试")
            .blocker(TaskBlockerCode.NO_PROGRESS_STOPPED.getCode())
            .build();
    assertThat(blocked.blockerMessage())
        .isEqualTo(TaskBlockerCatalog.messageFor(TaskBlockerCode.NO_PROGRESS_STOPPED.getCode()));
  }

  @Test
  void extractsWorkspacePathExitCodeAndEnrichesHistoricalExecutionItemRows() {
    assertThat(
            ToolTracePreview.extractWorkspacePath(
                AgentToolNames.WRITE_FILE, Map.of("path", "/workspace/src/app.py")))
        .isEqualTo("src/app.py");
    assertThat(
            ToolTracePreview.extractWorkspacePath(
                AgentToolNames.READ_FILE, Map.of("file_path", "/home/user/workspace/./report.md")))
        .isEqualTo("report.md");
    assertThat(
            ToolTracePreview.extractWorkspacePath(
                AgentToolNames.SEARCH_KNOWLEDGE, Map.of("query", "测试")))
        .isNull();

    assertThat(
            ToolTracePreview.extractExitCode(
                AgentToolNames.EXECUTE, "{\"exitCode\":0,\"stdout\":\"ok\"}"))
        .isEqualTo(0);
    assertThat(
            ToolTracePreview.extractExitCode(
                AgentToolNames.EXECUTE, "command failed (exit code: 137)"))
        .isEqualTo(137);
    assertThat(ToolTracePreview.extractExitCode(AgentToolNames.READ_FILE, "exit code: 0")).isNull();

    // 历史记录未写入语义字段时，ExecutionItemRow 投影时自动补齐 displayLabel / category / batchable / workspacePath /
    // exitCode。
    String legacyWriteSummary =
        "{\"id\":\"i-1\",\"taskId\":\"t-1\",\"callId\":\"c-1\",\"kind\":\"tool\","
            + "\"name\":\"write_file\",\"status\":\"completed\",\"preview\":\"/workspace/out.py\","
            + "\"outputPreview\":\"ok\",\"durationMillis\":10,\"startedAt\":\"2026-12-04T00:00:00Z\",\"revision\":2}";
    ExecutionItem enrichedWrite =
        new ExecutionItemRow(legacyWriteSummary, "{}", true, null, null).item();
    assertThat(enrichedWrite.displayLabel()).isEqualTo("编写代码文件");
    assertThat(enrichedWrite.category()).isEqualTo("write");
    assertThat(enrichedWrite.batchable()).isFalse();
    assertThat(enrichedWrite.workspacePath()).isEqualTo("out.py");

    String legacyExecSummary =
        "{\"id\":\"i-2\",\"taskId\":\"t-1\",\"callId\":\"c-2\",\"kind\":\"tool\","
            + "\"name\":\"execute\",\"status\":\"failed\",\"preview\":\"python bad.py\","
            + "\"outputPreview\":\"exit code: 2\",\"durationMillis\":20,\"startedAt\":\"2026-12-04T00:00:00Z\",\"revision\":2}";
    ExecutionItem enrichedExec =
        new ExecutionItemRow(legacyExecSummary, "{}", true, null, null).item();
    assertThat(enrichedExec.displayLabel()).isEqualTo("运行代码");
    assertThat(enrichedExec.category()).isEqualTo("terminal");
    assertThat(enrichedExec.exitCode()).isEqualTo(2);
  }

  @Test
  void sandboxSessionSpecAllows200sCallTimeoutFor180sCommandAndRejectsOver210s() {
    Instant deadline = Instant.now().plusSeconds(600);
    SandboxSessionSpec defaults =
        SandboxSessionSpec.builder()
            .ownerId("owner")
            .credentialVersion("v1")
            .operationId("op-default")
            .deadline(deadline)
            .build();
    assertThat(defaults.readTimeout()).isEqualTo(Duration.ofSeconds(65));
    assertThat(defaults.callTimeout()).isEqualTo(Duration.ofSeconds(70));

    SandboxSessionSpec longCommand =
        SandboxSessionSpec.builder()
            .ownerId("owner")
            .credentialVersion("v1")
            .operationId("op-180s")
            .deadline(deadline)
            .readTimeout(Duration.ofSeconds(195))
            .callTimeout(Duration.ofSeconds(200))
            .build();
    assertThat(longCommand.readTimeout()).isEqualTo(Duration.ofSeconds(195));
    assertThat(longCommand.callTimeout()).isEqualTo(Duration.ofSeconds(200));

    assertThatThrownBy(
            () ->
                SandboxSessionSpec.builder()
                    .ownerId("owner")
                    .credentialVersion("v1")
                    .operationId("op-too-long")
                    .deadline(deadline)
                    .readTimeout(Duration.ofSeconds(205))
                    .callTimeout(Duration.ofSeconds(211))
                    .build())
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void approvalServiceDetailIncludesStructuredMcpActionAlongsideLegacyMarkdownFields() {
    ApprovalStore approvals = mock(ApprovalStore.class);
    ApprovalService service =
        new ApprovalService(
            approvals,
            mock(ProposalDecisions.class),
            mock(ExternalActionStore.class),
            mock(KnowledgeApi.class),
            mock(CaptureAgentApi.class),
            mock(TaskFence.class),
            null);
    ProposalSummary summary =
        ProposalSummary.builder()
            .id("prop-1")
            .taskId("t-1")
            .goalRevision(1L)
            .kind(ProposalKind.MCP_ACTION.getCode())
            .targetId("conn-1")
            .baseRevision(0L)
            .status(ProposalStatus.PENDING.getCode())
            .summary("服务操作：Linear / create_issue")
            .digest("digest-1")
            .build();
    McpActionContent action =
        McpActionContent.builder()
            .connectionId("conn-1")
            .connectionName("Linear")
            .profile("linear")
            .tool("create_issue")
            .risk("write")
            .catalogHash("cat-1")
            .contractHash("con-1")
            .arguments(Map.of("title", "修复超时链", "priority", 1))
            .inputHash("hash-1")
            .build();
    when(approvals.inspect("owner", "prop-1")).thenReturn(summary);
    when(approvals.readContent("owner", "prop-1")).thenReturn(new McpActionProposalContent(action));

    ProposalDetail detail = service.detail("owner", "prop-1");
    assertThat(detail.beforeTitle()).isEqualTo("Linear / create_issue");
    assertThat(detail.beforeMarkdown()).isEqualTo("风险：write");
    assertThat(detail.afterMarkdown()).isEqualTo(JsonUtils.toCanonicalJson(action.arguments()));
    assertThat(detail.mcpAction()).isNotNull();
    assertThat(detail.mcpAction().connectionName()).isEqualTo("Linear");
    assertThat(detail.mcpAction().tool()).isEqualTo("create_issue");
    assertThat(detail.mcpAction().risk()).isEqualTo("write");
    assertThat(detail.mcpAction().arguments()).containsEntry("title", "修复超时链");
  }

  @Test
  void taskExecutionMiddlewareAppliesLoopProgressGuardToNonDispatchedToolsOnly() {
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
    PersonalMemoryStore memories = mock(PersonalMemoryStore.class);
    LoopProgressGuard guard = new LoopProgressGuard();
    RunLease lease =
        RunLease.builder()
            .ownerId("owner")
            .taskId("task-loop")
            .runId("run-1")
            .goalRevision(1L)
            .build();
    ExecutionPolicySnapshot policy =
        ExecutionPolicySnapshot.builder()
            .ownerId("owner")
            .taskId("task-loop")
            .budgetEpoch(1)
            .initialOptions(ModelExecutionOptions.defaults())
            .build();
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task-loop")
            .admissionGoalRevision(1L)
            .toolNames(Set.of(AgentToolNames.SEARCH_KNOWLEDGE, AgentToolNames.OPEN_REFERENCE))
            .askToolNames(Set.of())
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(false)
            .executionInputs(ExecutionInputs.empty())
            .approvalMode(ApprovalMode.DEFAULT)
            .build();
    // open_reference 由 ToolDispatcher 接管，search_knowledge 走原生路径。
    TaskExecutionMiddleware middleware =
        new TaskExecutionMiddleware(
            budgets,
            history,
            lease,
            policy,
            snapshot,
            () -> true,
            Schedulers.immediate(),
            memories,
            Set.of(AgentToolNames.OPEN_REFERENCE),
            guard);

    // 1. 已由 ToolDispatcher 接管的工具不重复记录轨迹也不重复扣 LoopProgressGuard。
    ToolUseBlock dispatchedCall =
        ToolUseBlock.builder()
            .id("disp-1")
            .name(AgentToolNames.OPEN_REFERENCE)
            .input(Map.of("handle", "ref-1"))
            .build();
    middleware
        .onActing(
            null,
            RuntimeContext.empty(),
            new ActingInput(List.of(dispatchedCall)),
            in ->
                Flux.just(
                    new ToolResultEndEvent(
                        "reply-0", "disp-1", AgentToolNames.OPEN_REFERENCE, ToolResultState.ERROR)))
        .collectList()
        .block();
    verify(history, never()).toolExecution(any(), any());

    // 2. 非接管原生工具连续 3 次相同失败 -> 第 3 次触发 RECOVERY_NO_PROGRESS 中止，并写入 no_progress_stopped。
    for (int attempt = 1; attempt <= 2; attempt++) {
      String callId = "call-" + attempt;
      ToolUseBlock call =
          ToolUseBlock.builder()
              .id(callId)
              .name(AgentToolNames.SEARCH_KNOWLEDGE)
              .input(Map.of("query", "same-broken-query"))
              .build();
      middleware
          .onActing(
              null,
              RuntimeContext.empty(),
              new ActingInput(List.of(call)),
              in ->
                  Flux.just(
                      new ToolResultTextDeltaEvent(
                          "reply-" + callId,
                          callId,
                          AgentToolNames.SEARCH_KNOWLEDGE,
                          "search failed"),
                      new ToolResultEndEvent(
                          "reply-" + callId,
                          callId,
                          AgentToolNames.SEARCH_KNOWLEDGE,
                          ToolResultState.ERROR)))
          .collectList()
          .block();
    }
    ToolUseBlock thirdCall =
        ToolUseBlock.builder()
            .id("call-3")
            .name(AgentToolNames.SEARCH_KNOWLEDGE)
            .input(Map.of("query", "same-broken-query"))
            .build();
    assertThatThrownBy(
            () ->
                middleware
                    .onActing(
                        null,
                        RuntimeContext.empty(),
                        new ActingInput(List.of(thirdCall)),
                        in ->
                            Flux.just(
                                new ToolResultTextDeltaEvent(
                                    "reply-3",
                                    "call-3",
                                    AgentToolNames.SEARCH_KNOWLEDGE,
                                    "search failed"),
                                new ToolResultEndEvent(
                                    "reply-3",
                                    "call-3",
                                    AgentToolNames.SEARCH_KNOWLEDGE,
                                    ToolResultState.ERROR)))
                    .collectList()
                    .block())
        .isInstanceOfSatisfying(
            IncompleteModelOutputException.class,
            ex -> assertThat(ex.getReason()).isEqualTo(Reason.RECOVERY_NO_PROGRESS));

    ArgumentCaptor<ExecutionItemDetail> itemCaptor =
        ArgumentCaptor.forClass(ExecutionItemDetail.class);
    verify(history, times(6)).toolExecution(eq(lease), itemCaptor.capture());
    ExecutionItem last = itemCaptor.getAllValues().getLast().item();
    assertThat(last.errorCode()).isEqualTo(TaskBlockerCode.NO_PROGRESS_STOPPED.getCode());
    assertThat(last.displayLabel()).isEqualTo("搜索知识库");
    assertThat(last.category()).isEqualTo("search");
    assertThat(last.batchable()).isTrue();
  }

  @Test
  void executionHistoryProgressUsesSingleTableTaskMetaAndEmitsLightweightActivityPayload() {
    ExecutionHistoryMapper mapper = mock(ExecutionHistoryMapper.class);
    TaskMapper tasks = mock(TaskMapper.class);
    TaskFence fence = mock(TaskFence.class);
    ConversationEvents events = mock(ConversationEvents.class);
    when(fence.fenced(any(), any())).thenAnswer(inv -> ((Supplier<?>) inv.getArgument(1)).get());
    RunLease lease =
        RunLease.builder()
            .ownerId("owner")
            .taskId("t-1")
            .conversationId("c-1")
            .runId("r-1")
            .build();
    when(tasks.findTaskMeta("owner", "t-1"))
        .thenReturn(
            TaskMetaRow.builder()
                .id("t-1")
                .conversationId("c-1")
                .ownerId("owner")
                .goalRevision(1L)
                .status("running")
                .currentAction("model")
                .build());

    MybatisExecutionHistoryStore store =
        new MybatisExecutionHistoryStore(mapper, tasks, fence, events, null, null);
    store.progress(lease, "preparing:read_file");

    verify(tasks, never()).task(any(), any());
    verify(mapper).setActivity("t-1", "preparing:read_file");
    ArgumentCaptor<EventPayload> payloadCaptor = ArgumentCaptor.forClass(EventPayload.class);
    verify(events)
        .append(eq("t-1"), eq("c-1"), eq(ConversationEventKind.ACTIVITY), payloadCaptor.capture());
    assertThat(payloadCaptor.getValue().task()).isNull();
    assertThat(payloadCaptor.getValue().currentAction()).isEqualTo("preparing:read_file");
  }
}
