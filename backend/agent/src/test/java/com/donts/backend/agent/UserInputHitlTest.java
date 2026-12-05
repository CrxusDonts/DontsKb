package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.ProposalDecisions;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.PrepareProposalCommand;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalResolution;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.dto.UserInputAnswer;
import com.donts.backend.agent.application.approval.dto.UserInputContent;
import com.donts.backend.agent.application.approval.dto.UserInputOption;
import com.donts.backend.agent.application.approval.dto.UserInputProposalContent;
import com.donts.backend.agent.application.approval.dto.UserInputQuestion;
import com.donts.backend.agent.application.approval.dto.UserInputResponse;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.capture.port.CaptureGrantStore;
import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.artifact.BlockSources;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.ModelArtifactReferences;
import com.donts.backend.agent.application.content.artifact.port.DocumentArtifactStore;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemKind;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.tool.OpenReferenceToolHandler;
import com.donts.backend.agent.application.execution.tool.SearchReferencesToolHandler;
import com.donts.backend.agent.application.material.ExecutionResults;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.CorrectionProgress;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.infrastructure.engine.AgentScopeEngine;
import com.donts.backend.agent.infrastructure.engine.AgentScopeToolBridge;
import com.donts.backend.agent.infrastructure.engine.approval.UserInputTools;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals;
import com.donts.backend.agent.infrastructure.engine.contentedit.BlockSourceTool;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentReadTools;
import com.donts.backend.agent.infrastructure.engine.context.ResultReadTool;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.agent.infrastructure.execution.task.TaskQueueSignal;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.approval.MybatisApprovalStore;
import com.donts.backend.agent.infrastructure.persistence.approval.ProposalRow;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.execution.ExecutionItemRow;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.Toolkit;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class UserInputHitlTest {
  private static final RunLease LEASE =
      RunLease.builder()
          .runId("run-hitl")
          .taskId("task-hitl")
          .conversationId("conv-hitl")
          .ownerId("owner")
          .sessionDigest("sess-digest")
          .fencing(1)
          .goalRevision(1)
          .build();

  private static final ExecutionPolicySnapshot POLICY =
      ExecutionPolicySnapshot.builder()
          .ownerId("owner")
          .taskId("task-hitl")
          .budgetEpoch(1)
          .limits(ExecutionLimits.defaults())
          .modelId("m")
          .modelVersion("v1")
          .initialOptions(ModelExecutionOptions.defaults())
          .build();

  private static String sha256(String data) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(data.getBytes(StandardCharsets.UTF_8)));
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  private static ProposalRow sampleUserInputRow(String digest) {
    UserInputContent content =
        new UserInputContent(
            "确认输出形式",
            "需要确定文档范围",
            List.of(
                UserInputQuestion.builder()
                    .id("format")
                    .prompt("选择产出形式")
                    .selectionMode("single")
                    .required(true)
                    .allowCustomInput(true)
                    .options(
                        List.of(
                            new UserInputOption("doc", "完整文档", null, true),
                            new UserInputOption("outline", "简要大纲", null, false)))
                    .build(),
                UserInputQuestion.builder()
                    .id("strict")
                    .prompt("只读选项")
                    .selectionMode("single")
                    .required(false)
                    .allowCustomInput(false)
                    .options(List.of(new UserInputOption("a", "A", null, false)))
                    .build()));
    String body = JsonUtils.toJson(content);
    ProposalRow row = new ProposalRow();
    row.setId("prop-1");
    row.setTaskId("task-hitl");
    row.setOwnerId("owner");
    row.setRunId("run-hitl");
    row.setGoalRevision(1);
    row.setCallId("call-ask-1");
    row.setKind(ProposalKind.USER_INPUT.getCode());
    row.setTargetId("prop-1");
    row.setBaseRevision(0);
    row.setSummary("向用户确认：确认输出形式");
    row.setDigest(digest == null ? sha256(body) : digest);
    row.setStatus(ProposalStatus.PENDING.getCode());
    row.setBody(body);
    row.setExpiresAt(Instant.now().plusSeconds(3600));
    return row;
  }

  @Test
  void askUserSuspendsOnValidCallRecoveringFromInvalidArgsAndResumesAfterUserResponse() {
    TaskFence fence = mock(TaskFence.class);
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    TaskStreamStore streams = mock(TaskStreamStore.class);
    ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
    TaskMaterialStore materialStore = mock(TaskMaterialStore.class);
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
    when(materialStore.materialViews(LEASE)).thenReturn(List.of());
    doAnswer(inv -> ((Supplier<?>) inv.getArgument(1)).get()).when(fence).fenced(eq(LEASE), any());

    List<ExecutionItemDetail> recordedItems = new ArrayList<>();
    doAnswer(
            inv -> {
              recordedItems.add(inv.getArgument(1));
              return null;
            })
        .when(history)
        .toolExecution(eq(LEASE), any());

    // Stateful in-memory ApprovalStore capturing prepared user_input proposal and response
    AtomicReference<ProposalRow> storedProposal = new AtomicReference<>();
    ApprovalStore approvalStore = mock(ApprovalStore.class);
    when(approvalStore.prepare(any(PrepareProposalCommand.class)))
        .thenAnswer(
            inv -> {
              PrepareProposalCommand command = inv.getArgument(0);
              UserInputContent content = ((UserInputProposalContent) command.content()).prompt();
              String body = JsonUtils.toJson(content);
              ProposalRow row = new ProposalRow();
              row.setId("prop-hitl-1");
              row.setTaskId(LEASE.taskId());
              row.setOwnerId(LEASE.ownerId());
              row.setRunId(LEASE.runId());
              row.setGoalRevision(LEASE.goalRevision());
              row.setCallId(command.callId());
              row.setKind(ProposalKind.USER_INPUT.getCode());
              row.setTargetId("prop-hitl-1");
              row.setBaseRevision(0);
              row.setSummary(command.summary());
              row.setDigest(sha256(body));
              row.setStatus(ProposalStatus.PENDING.getCode());
              row.setBody(body);
              row.setExpiresAt(Instant.now().plusSeconds(86400));
              storedProposal.set(row);
              return row.view();
            });
    when(approvalStore.byCall(eq("owner"), eq("task-hitl"), eq(1L), anyString()))
        .thenAnswer(
            inv -> {
              ProposalRow row = storedProposal.get();
              return row != null && row.getCallId().equals(inv.getArgument(3))
                  ? Optional.of(row.view())
                  : Optional.empty();
            });
    when(approvalStore.body(eq("owner"), eq("prop-hitl-1")))
        .thenAnswer(inv -> storedProposal.get().getBody());
    when(approvalStore.resolutions(LEASE))
        .thenAnswer(
            inv -> {
              ProposalRow row = storedProposal.get();
              if (row == null) {
                return List.of();
              }
              return List.of(
                  new ProposalResolution(
                      row.getCallId(),
                      row.getGoalRevision(),
                      row.getStatus(),
                      row.view().receipt(),
                      row.getResponse()));
            });

    DocumentCandidates docCandidates = mock(DocumentCandidates.class);
    when(docCandidates.systemDecisions(any())).thenReturn(Map.of());

    ApprovalService approvalService =
        new ApprovalService(approvalStore, mock(), mock(), mock(), mock(), fence, mock());
    UserInputTools userInputTools =
        new UserInputTools(approvalService, approvalStore, Schedulers.immediate());

    CapabilitySnapshot snapshot =
        PromptFixtures.snapshot(Set.of(), false, false, false).toBuilder()
            .taskId("task-hitl")
            .build();
    RunInput runInput =
        RunInput.builder()
            .lease(LEASE)
            .goal("整理系统方案文档")
            .modelId("m")
            .modelVersion("v1")
            .history(HistoryWindow.freeze(List.of()))
            .previousOutput("")
            .policy(POLICY)
            .capabilities(snapshot)
            .build();

    AgentModelFactory factory = mock(AgentModelFactory.class);
    AtomicInteger turn = new AtomicInteger();
    Model scripted =
        new Model() {
          @Override
          public String getModelName() {
            return "hitl-test";
          }

          @Override
          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> schema, GenerateOptions options) {
            int step = turn.incrementAndGet();
            if (step == 1) {
              // Step 1: Invalid ask_user args (empty options & custom input disabled) -> returns
              // error without suspending
              return Flux.just(
                  ChatResponse.builder()
                      .content(
                          List.of(
                              ToolUseBlock.builder()
                                  .id("call-bad")
                                  .name("ask_user")
                                  .input(
                                      Map.of(
                                          "title",
                                          "无效问题",
                                          "questions",
                                          List.of(
                                              Map.of(
                                                  "id",
                                                  "q1",
                                                  "prompt",
                                                  "缺少选项且禁用补充输入",
                                                  "allowCustomInput",
                                                  false,
                                                  "options",
                                                  List.of()))))
                                  .build()))
                      .finishReason("tool_use")
                      .build());
            }
            if (step == 2) {
              // Verify model received validation diagnostic cleanly instead of suspending
              boolean sawBadError =
                  messages.stream()
                      .filter(m -> m.getRole() == MsgRole.TOOL)
                      .flatMap(m -> m.getContent().stream())
                      .anyMatch(
                          b ->
                              b instanceof ToolResultBlock tr
                                  && "call-bad".equals(tr.getId())
                                  && tr.getOutput().stream()
                                      .map(Object::toString)
                                      .anyMatch(s -> s.contains("ask_user 参数无效")));
              assertThat(sawBadError).isTrue();
              // Step 2: Valid ask_user -> suspends cleanly
              return Flux.just(
                  ChatResponse.builder()
                      .content(
                          List.of(
                              ToolUseBlock.builder()
                                  .id("call-good")
                                  .name("ask_user")
                                  .input(
                                      Map.of(
                                          "title",
                                          "确认输出形式",
                                          "context",
                                          "开始撰写前确认文档格式",
                                          "questions",
                                          List.of(
                                              Map.of(
                                                  "id",
                                                  "format",
                                                  "prompt",
                                                  "目标格式是什么？",
                                                  "selectionMode",
                                                  "single",
                                                  "required",
                                                  true,
                                                  "options",
                                                  List.of(
                                                      Map.of(
                                                          "id",
                                                          "doc",
                                                          "label",
                                                          "文档",
                                                          "recommended",
                                                          true),
                                                      Map.of("id", "outline", "label", "大纲"))))))
                                  .build()))
                      .finishReason("tool_use")
                      .build());
            }
            // Step 3 (after resume): Verify ApprovalResumption injected formatted user reply
            String resumedToolText =
                messages.stream()
                    .filter(m -> m.getRole() == MsgRole.TOOL)
                    .flatMap(m -> m.getContent().stream())
                    .filter(b -> b instanceof ToolResultBlock tr && "call-good".equals(tr.getId()))
                    .map(b -> ((ToolResultBlock) b).getOutput().toString())
                    .findFirst()
                    .orElse("");
            assertThat(resumedToolText)
                .contains("\"status\":\"answered\"")
                .contains("\"selectedLabels\":[\"文档\"]")
                .contains("\"customText\":\"加架构图\"");
            return Flux.just(
                ChatResponse.builder()
                    .content(List.of(TextBlock.builder().text("已按文档+架构图方案完成").build()))
                    .finishReason("stop")
                    .build());
          }
        };
    when(factory.createBound(any(), any())).thenReturn(scripted);

    KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
    TavilyTools tavily = mock(TavilyTools.class);
    when(tavily.toolkit(any(), any())).thenReturn(new Toolkit());
    PersonalMemoryStore memory = mock(PersonalMemoryStore.class);
    TaskModelSelections selections = mock(TaskModelSelections.class);
    when(selections.beginRequest(any(), anyString(), anyBoolean()))
        .thenAnswer(
            inv ->
                ModelRequestBinding.builder()
                    .ownerId("owner")
                    .requestId(inv.getArgument(1))
                    .model(new ModelView("m", "model", "v1", true, "responses"))
                    .options(ModelExecutionOptions.defaults())
                    .remaining(new ExecutionBudgetRemaining(600_000, 128))
                    .dispatchAllowed(true)
                    .build());

    CandidateToolFixtures candidates =
        new CandidateToolFixtures(
            new DocumentReadTools(
                docCandidates, mock(KnowledgeApi.class), fence, Schedulers.immediate(), null),
            docCandidates,
            mock(ModelReferences.class),
            fence,
            Schedulers.immediate(),
            mock(ModelArtifactReferences.class),
            mock(CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    BlockSources blockSources = mock(BlockSources.class);
    DocumentArtifacts docArtifacts = mock(DocumentArtifacts.class);
    ArtifactTools artifacts =
        new ArtifactTools(
            new BlockSourceTool(blockSources, fence, Schedulers.immediate()),
            docArtifacts,
            blockSources,
            mock(MaterialContentReader.class),
            fence,
            materialStore,
            Schedulers.immediate(),
            mock(ArtifactVisuals.class),
            mock(ModelReferences.class),
            mock(CorrectionProgress.class),
            ModelToolCallFixtures.memory());

    var references = mock(com.donts.backend.agent.application.conversation.OpenReference.class);
    var dispatcher =
        candidates.dispatcher(
            budgets,
            history,
            approvalStore,
            new OpenReferenceToolHandler(references),
            new SearchReferencesToolHandler(references));
    var bridge = new AgentScopeToolBridge(dispatcher, Schedulers.immediate());

    AgentScopeEngine engine =
        new AgentScopeEngine(
            memory,
            new KnowledgeTools(mock(KnowledgeSearchApi.class), materials, Schedulers.immediate()),
            new McpTools(
                mock(McpConnectionStore.class),
                mock(McpGateway.class),
                fence,
                materialStore,
                materials,
                Schedulers.immediate(),
                org.mockito.Mockito.mock(
                    com.donts.backend.agent.application.mcp.McpBusinessAccess.class)),
            new McpActionTools(
                mock(McpConnectionStore.class),
                mock(McpGateway.class),
                fence,
                approvalService,
                Schedulers.immediate(),
                org.mockito.Mockito.mock(
                    com.donts.backend.agent.application.mcp.McpBusinessAccess.class),
                org.mockito.Mockito.mock(
                    com.donts.backend.agent.application.mcp.McpAccessRequests.class)),
            candidates.reads(),
            candidates.candidates(),
            artifacts,
            new CaptureTools(
                mock(CaptureAgentApi.class), materials, approvalService, Schedulers.immediate()),
            tavily,
            new ApprovalResumption(approvalStore),
            new InMemoryAgentStateStore(),
            fence,
            budgets,
            streams,
            history,
            materialStore,
            Schedulers.immediate(),
            factory,
            mock(SandboxExecution.class),
            selections,
            new AgentModelGate(),
            null,
            new ResultReadTool(mock(ExecutionResults.class), Schedulers.immediate()),
            null,
            userInputTools,
            dispatcher,
            bridge,
            mock(com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages.class),
            null,
            null,
            null,
            AgentTracer.noop());

    // Run 1: suspends cleanly with PausedForDecision and records waiting_confirmation trace
    EngineRunResult first =
        engine.execute(
            runInput, mock(StreamSink.class), () -> true, CurrentEngineFixtures.completeDelivery());
    assertThat(first)
        .isInstanceOfSatisfying(
            EngineRunResult.PausedForDecision.class,
            paused -> {
              assertThat(paused.proposalId()).isEqualTo("prop-hitl-1");
              assertThat(paused.proposalKind()).isEqualTo("user_input");
            });
    assertThat(storedProposal.get()).isNotNull();
    assertThat(storedProposal.get().getKind()).isEqualTo("user_input");
    assertThat(recordedItems)
        .anySatisfy(
            item -> {
              if ("call-good".equals(item.item().callId())) {
                assertThat(item.item().status())
                    .isEqualTo(ExecutionItemStatus.WAITING_CONFIRMATION.getCode());
                assertThat(item.item().outputPreview()).isEqualTo("等待用户回复");
              }
            });

    // Calling resume BEFORE user responds remains paused cleanly
    EngineRunResult stillPaused =
        engine.execute(
            runInput, mock(StreamSink.class), () -> true, CurrentEngineFixtures.completeDelivery());
    assertThat(stillPaused).isInstanceOf(EngineRunResult.PausedForDecision.class);

    // Simulate user responding to the proposal
    ProposalRow pending = storedProposal.get();
    UserInputResponse userResponse =
        new UserInputResponse(
            false,
            List.of(new UserInputAnswer("format", List.of("doc"), "加架构图")),
            Instant.now().toString());
    OperationReceipt receipt =
        OperationReceipt.builder()
            .action("user_input")
            .targetId(pending.getId())
            .operationId("op-user-1")
            .revision(1L)
            .resultHash("hash")
            .changedBlockIds(List.of())
            .build();
    pending.setStatus(ProposalStatus.APPLIED.getCode());
    pending.setReceipt(JsonUtils.toJson(receipt));
    pending.setResponse(JsonUtils.toJson(userResponse));

    // Run 2: resumes checkpoint, injects answer into ReAct loop, and completes task
    EngineRunResult outcome =
        engine.execute(
            runInput, mock(StreamSink.class), () -> true, CurrentEngineFixtures.completeDelivery());
    assertThat(outcome)
        .isInstanceOfSatisfying(
            EngineRunResult.Completed.class,
            done -> assertThat(done.candidateAnswer()).isEqualTo("已按文档+架构图方案完成"));
  }

  @Test
  void respondUserInputEnforcesValidationIdempotencyAndConfirmConflict() {
    ApprovalMapper mapper = mock(ApprovalMapper.class);
    TaskMapper tasks = mock(TaskMapper.class);
    ConversationMapper conversations = mock(ConversationMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    TaskQueueSignal queueSignal = mock(TaskQueueSignal.class);

    TaskFence fence =
        new TaskFence() {
          @Override
          public <T> T fenced(RunLease lease, Supplier<T> action) {
            return action.get();
          }

          @Override
          public void assertActive(RunLease lease) {}
        };

    @SuppressWarnings("unchecked")
    ObjectProvider<TaskQueueSignal> signalProvider = mock(ObjectProvider.class);
    when(signalProvider.getIfAvailable()).thenReturn(queueSignal);
    MybatisApprovalStore store =
        new MybatisApprovalStore(
            mapper,
            tasks,
            conversations,
            events,
            fence,
            mock(ObjectProvider.class),
            signalProvider);

    ProposalDecisions decisions =
        new ProposalDecisions(
            store,
            mock(ExternalActionStore.class),
            mock(KnowledgeApi.class),
            mock(KnowledgeEditApi.class),
            mock(CaptureAgentApi.class),
            mock(CaptureGrantStore.class),
            mock(DocumentArtifactStore.class),
            identity,
            fence);

    SessionReference session = new SessionReference("owner", "sess-digest");
    when(identity.isActive(any())).thenReturn(true);

    TaskRow task = new TaskRow();
    task.setId("task-hitl");
    task.setOwnerId("owner");
    task.setConversationId("conv-hitl");
    task.setGoalRevision(1);
    task.setStatus("waiting_confirmation");
    task.setSessionDigest("sess-digest");
    when(tasks.task("owner", "task-hitl")).thenReturn(task);
    when(conversations.lockConversation("owner", "conv-hitl")).thenReturn("conv-hitl");

    ProposalRow row = sampleUserInputRow(null);
    when(mapper.get("owner", "prop-1")).thenReturn(row);

    // 1. Missing required question -> INVALID_INPUT
    assertThatThrownBy(
            () -> decisions.respond(session, "prop-1", "op-1", row.getDigest(), false, List.of()))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);

    // 2. Single-select > 1 option -> INVALID_INPUT
    assertThatThrownBy(
            () ->
                decisions.respond(
                    session,
                    "prop-1",
                    "op-1",
                    row.getDigest(),
                    false,
                    List.of(new UserInputAnswer("format", List.of("doc", "outline"), null))))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);

    // 3. customText on question with allowCustomInput=false -> INVALID_INPUT
    assertThatThrownBy(
            () ->
                decisions.respond(
                    session,
                    "prop-1",
                    "op-1",
                    row.getDigest(),
                    false,
                    List.of(
                        new UserInputAnswer("format", List.of("doc"), null),
                        new UserInputAnswer("strict", List.of(), "not allowed"))))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);

    // 4. Confirm endpoint must reject user_input proposals
    ApprovalService service =
        new ApprovalService(store, decisions, mock(), mock(), mock(), fence, mock());
    assertThatThrownBy(
            () -> service.confirm(session, "prop-1", UUID.randomUUID().toString(), row.getDigest()))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);

    // 5. Skipped submission succeeds even with required questions and wakes queue
    List<String> capturedOpDigest = new ArrayList<>();
    doAnswer(
            inv -> {
              row.setStatus(inv.getArgument(1));
              row.setReceipt(inv.getArgument(2));
              row.setResponse(inv.getArgument(3));
              return null;
            })
        .when(mapper)
        .resolveWithResponse(eq("prop-1"), eq("applied"), anyString(), anyString());
    doAnswer(
            inv -> {
              capturedOpDigest.add(inv.getArgument(4));
              return null;
            })
        .when(mapper)
        .record(eq("owner"), eq("op-skip"), eq("prop-1"), eq("respond"), anyString());
    when(mapper.pending("task-hitl", 1L)).thenReturn(false);

    ProposalSummary skippedSummary =
        decisions.respond(session, "prop-1", "op-skip", row.getDigest(), true, List.of());
    assertThat(skippedSummary.status()).isEqualTo("applied");
    assertThat(skippedSummary.receipt()).isNotNull();
    assertThat(skippedSummary.receipt().action()).isEqualTo("user_input");
    verify(tasks).requeue("task-hitl");
    verify(queueSignal).afterCommitWake();
    verify(events).appendTask(task, ConversationEventKind.RESULT);

    // 6. Idempotent retry with same operationId & payload returns existing summary
    when(mapper.operation("owner", "op-skip")).thenReturn(row);
    when(mapper.fingerprint("owner", "op-skip"))
        .thenReturn("respond:" + capturedOpDigest.getFirst());
    ProposalSummary retried =
        decisions.respond(session, "prop-1", "op-skip", row.getDigest(), true, List.of());
    assertThat(retried.status()).isEqualTo("applied");

    // 7. Conflicting answers with same operationId -> OPERATION_CONFLICT
    assertThatThrownBy(
            () ->
                decisions.respond(
                    session,
                    "prop-1",
                    "op-skip",
                    row.getDigest(),
                    false,
                    List.of(new UserInputAnswer("format", List.of("doc"), null))))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);
  }

  @Test
  void executionItemRowProjectsAskUserStatusAndOutputPreview() {
    ExecutionItem baseItem =
        ExecutionItem.builder()
            .id("item-1")
            .taskId("t-1")
            .callId("c-1")
            .kind(ExecutionItemKind.TOOL.getCode())
            .name("ask_user")
            .status(ExecutionItemStatus.WAITING_CONFIRMATION.getCode())
            .preview("确认输出形式")
            .outputPreview("")
            .startedAt(Instant.now())
            .durationMillis(0)
            .revision(2)
            .build();
    String summaryJson = JsonUtils.toJson(baseItem);
    String detailJson = JsonUtils.toJson(new ExecutionItemDetail(baseItem, "{}", "", false, false));

    ExecutionItemRow pending =
        new ExecutionItemRow(summaryJson, detailJson, false, "pending", null);
    assertThat(pending.item().status()).isEqualTo("waiting_confirmation");
    assertThat(pending.item().outputPreview()).isEqualTo("等待用户回复");

    String receiptJson =
        JsonUtils.toJson(
            OperationReceipt.builder()
                .action("user_input")
                .targetId("prop-1")
                .operationId("op-1")
                .revision(1L)
                .resultHash("hash")
                .changedBlockIds(List.of())
                .build());
    ExecutionItemRow applied =
        new ExecutionItemRow(summaryJson, detailJson, false, "applied", receiptJson);
    assertThat(applied.item().status()).isEqualTo("completed");
    assertThat(applied.item().outputPreview()).isEqualTo("用户已回复");
  }
}
