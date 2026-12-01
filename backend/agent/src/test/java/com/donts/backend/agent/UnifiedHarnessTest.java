package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.approval.UserInputTools;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.checkpoint.*;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentReadTools;
import com.donts.backend.agent.infrastructure.engine.mcp.*;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.knowledge.api.*;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.*;
import io.agentscope.core.message.*;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.model.*;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.SchemaOnlyTool;
import io.agentscope.core.tool.Toolkit;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class UnifiedHarnessTest {
  static final Set<String> EXPECTED =
      Set.of(
          "open_reference",
          "search_knowledge",
          "read_document",
          "read_document_blocks",
          "read_block_source",
          "prepare_document_artifact",
          "inspect_document_artifact",
          "get_document_capabilities",
          "inspect_document_candidate",
          "apply_document_candidate",
          "prepare_document_edit",
          "prepare_document_create",
          "read_capture",
          "create_capture_note",
          "list_connection_tools",
          "query_connection",
          "list_connection_actions",
          "prepare_connection_action");
  static final Set<String> WRITES =
      Set.of("apply_document_candidate", "create_capture_note", "prepare_connection_action");
  final TaskStore tasks = mock(TaskStore.class);
  final TaskFence fence = mock(TaskFence.class);
  final TaskBudgetStore budgets = mock(TaskBudgetStore.class);
  final TaskStreamStore streams = mock(TaskStreamStore.class);
  final ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
  final TaskMaterialStore materialStore = mock(TaskMaterialStore.class);
  final ApprovalService approvals = mock(ApprovalService.class);
  final KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
  final McpConnectionStore connections = mock(McpConnectionStore.class);
  final McpGateway gateway = mock(McpGateway.class);
  final KnowledgeSearchApi search = mock(KnowledgeSearchApi.class);
  final TavilyTools tavily = mock(TavilyTools.class);
  final KnowledgeTools knowledge = new KnowledgeTools(search, materials, Schedulers.immediate());
  final DocumentCandidates documentCandidates = mock(DocumentCandidates.class);
  final DocumentReadTools readTools =
      new DocumentReadTools(
          documentCandidates, mock(KnowledgeApi.class), fence, Schedulers.immediate(), null);
  final CaptureTools capture =
      new CaptureTools(mock(CaptureAgentApi.class), materials, approvals, Schedulers.immediate());
  final McpTools mcp =
      new McpTools(
          connections,
          gateway,
          fence,
          materialStore,
          materials,
          Schedulers.immediate(),
          org.mockito.Mockito.mock(
              com.donts.backend.agent.application.mcp.McpBusinessAccess.class));
  final McpActionTools action =
      new McpActionTools(
          connections,
          gateway,
          fence,
          approvals,
          Schedulers.immediate(),
          org.mockito.Mockito.mock(com.donts.backend.agent.application.mcp.McpBusinessAccess.class),
          org.mockito.Mockito.mock(
              com.donts.backend.agent.application.mcp.McpAccessRequests.class));
  final RunLease lease =
      RunLease.builder()
          .runId("run")
          .taskId("task")
          .conversationId("conversation")
          .ownerId("owner")
          .sessionDigest("digest")
          .fencing(1)
          .goalRevision(1)
          .build();
  final ExecutionPolicySnapshot policy =
      ExecutionPolicySnapshot.builder()
          .ownerId("owner")
          .taskId("task")
          .budgetEpoch(1)
          .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
          .modelId("m")
          .modelVersion("v")
          .initialOptions(
              com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults())
          .build();

  {
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600000, 128));
    when(tavily.toolkit(any(), any())).thenAnswer(ignored -> new Toolkit());
    when(materialStore.materialViews(any())).thenReturn(List.of());
    doAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get())
        .when(fence)
        .fenced(any(), any());
  }

  private Set<String> currentNames() {
    Set<String> names = new HashSet<>(EXPECTED);
    names.addAll(
        Set.of(
            "revise_document_candidate",
            "discard_document_candidate",
            "revise_document_artifact",
            "discard_document_artifact",
            "read_execution_result",
            "ask_user"));
    return names;
  }

  CapabilitySnapshot currentSnapshot() {
    return CapabilitySnapshot.builder()
        .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
        .taskId("task")
        .admissionGoalRevision(1)
        .toolNames(currentNames())
        .askToolNames(WRITES)
        .artifactKinds(
            Set.copyOf(com.donts.backend.agent.application.content.artifact.dto.ArtifactKind.CODES))
        .mcpScopes(
            List.of(
                new com.donts.backend.agent.application.mcp.dto.McpScope(
                    "c", "c", "t", "hash", "g")))
        .skills(List.of())
        .sandboxEnabled(false)
        .executionInputs(com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
        .build();
  }

  RunInput runInput(CapabilitySnapshot snapshot) {
    return RunInput.builder()
        .lease(lease)
        .goal("统一目标")
        .modelId("m")
        .modelVersion("v")
        .history(HistoryWindow.freeze(List.of()))
        .previousOutput("")
        .policy(policy)
        .capabilities(snapshot)
        .build();
  }

  CandidateToolFixtures currentCandidateTools() {
    return currentCandidateTools(documentCandidates);
  }

  private CandidateToolFixtures currentCandidateTools(DocumentCandidates candidates) {
    var readTools =
        new DocumentReadTools(
            candidates, mock(KnowledgeApi.class), fence, Schedulers.immediate(), null);
    return new CandidateToolFixtures(
        readTools,
        candidates,
        mock(com.donts.backend.agent.application.content.ModelReferences.class),
        fence,
        Schedulers.immediate(),
        mock(com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
        mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
        ModelToolCallFixtures.memory());
  }

  ArtifactTools currentArtifactTools() {
    var sources = mock(com.donts.backend.agent.application.content.artifact.BlockSources.class);
    var artifacts =
        mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class);
    return new ArtifactTools(
        new com.donts.backend.agent.infrastructure.engine.contentedit.BlockSourceTool(
            sources, fence, Schedulers.immediate()),
        artifacts,
        sources,
        mock(com.donts.backend.agent.application.material.MaterialContentReader.class),
        fence,
        materialStore,
        Schedulers.immediate(),
        mock(com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals.class),
        mock(com.donts.backend.agent.application.content.ModelReferences.class),
        mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
        ModelToolCallFixtures.memory());
  }

  private AgentScopeEngine engine(
      AgentModelFactory factory,
      com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution sandbox,
      PersonalMemoryStore memory,
      CandidateToolFixtures candidates,
      ArtifactTools artifacts) {
    var selections = mock(com.donts.backend.agent.application.model.TaskModelSelections.class);
    when(selections.beginRequest(any(), anyString(), anyBoolean()))
        .thenAnswer(
            invocation ->
                com.donts.backend.agent.application.model.dto.ModelRequestBinding.builder()
                    .ownerId("owner")
                    .requestId(invocation.getArgument(1))
                    .model(
                        new com.donts.backend.agent.application.model.dto.ModelView(
                            "m", "model", "v", true, "responses"))
                    .options(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .remaining(new ExecutionBudgetRemaining(600000, 128))
                    .dispatchAllowed(true)
                    .build());
    var openRef =
        new com.donts.backend.agent.application.execution.tool.OpenReferenceToolHandler(
            mock(com.donts.backend.agent.application.conversation.OpenReference.class));
    var approvals = mock(ApprovalStore.class);
    var dispatcher = candidates.dispatcher(budgets, history, approvals, openRef);
    var bridge = new AgentScopeToolBridge(dispatcher, Schedulers.immediate());
    return new AgentScopeEngine(
        memory,
        knowledge,
        mcp,
        action,
        candidates.reads(),
        candidates.candidates(),
        artifacts,
        capture,
        tavily,
        new ApprovalResumption(approvals),
        new InMemoryAgentStateStore(),
        fence,
        budgets,
        streams,
        history,
        materialStore,
        Schedulers.immediate(),
        factory,
        sandbox,
        selections,
        new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate(),
        null,
        new com.donts.backend.agent.infrastructure.engine.context.ResultReadTool(
            mock(com.donts.backend.agent.application.material.ExecutionResults.class),
            Schedulers.immediate()),
        null,
        new UserInputTools(
            mock(ApprovalService.class), mock(ApprovalStore.class), Schedulers.immediate()),
        dispatcher,
        bridge,
        mock(com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages.class),
        null);
  }

  Toolkit toolkit() {
    Toolkit kit = knowledge.toolkit(lease);
    kit.registerTool(
        new SchemaOnlyTool(
            "open_reference", "fixture", Map.of("type", "object", "properties", Map.of())));
    for (Toolkit source :
        List.of(
            currentCandidateTools().toolkit(lease, () -> true),
            currentArtifactTools()
                .toolkit(
                    lease,
                    () -> true,
                    Set.copyOf(
                        com.donts.backend.agent.application.content.artifact.dto.ArtifactKind
                            .CODES)),
            capture.toolkit(lease),
            mcp.toolkit(lease),
            action.toolkit(lease),
            new com.donts.backend.agent.infrastructure.engine.context.ResultReadTool(
                    mock(com.donts.backend.agent.application.material.ExecutionResults.class),
                    Schedulers.immediate())
                .toolkit(lease),
            new UserInputTools(
                    mock(ApprovalService.class), mock(ApprovalStore.class), Schedulers.immediate())
                .toolkit(lease))) {
      source.getToolNames().forEach(name -> kit.registerAgentTool(source.getTool(name)));
    }
    kit.removeTool(McpActionTools.REQUEST_ACCESS);
    return kit;
  }

  TaskExecutionMiddleware middleware(CapabilitySnapshot snapshot) {
    return new TaskExecutionMiddleware(
        budgets,
        history,
        lease,
        policy,
        snapshot,
        () -> true,
        Schedulers.immediate(),
        mock(PersonalMemoryStore.class),
        Set.of());
  }

  private static StreamSink textOnlySink(java.util.function.Consumer<String> onText) {
    return new StreamSink() {
      @Override
      public void accept(String text) {
        onText.accept(text);
      }

      @Override
      public void thinking(String text) {}

      @Override
      public void boundary() {}
    };
  }

  Model model(java.util.function.BiFunction<List<Msg>, List<ToolSchema>, ChatResponse> response) {
    return new Model() {
      public String getModelName() {
        return "deterministic";
      }

      public Flux<ChatResponse> stream(
          List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
        return Flux.defer(() -> Flux.just(response.apply(messages, tools)));
      }
    };
  }

  ChatResponse text() {
    return ChatResponse.builder()
        .content(List.of(TextBlock.builder().text("统一回答").build()))
        .finishReason("stop")
        .build();
  }

  ToolUseBlock call(String name) {
    return ToolUseBlock.builder().id("call").name(name).input(Map.of()).build();
  }

  @Test
  void executionUsesOnlyTheMostRecentFrozenGoalToReadScopedPreferences() {
    var factory = mock(AgentModelFactory.class);
    var memory = mock(PersonalMemoryStore.class);
    String previousGoal = "请起草团队周报";
    when(memory.recall(lease, previousGoal)).thenReturn("承接任务偏好样本");
    when(factory.createBound(any()))
        .thenReturn(
            model(
                (messages, tools) -> {
                  assertThat(messages)
                      .extracting(Msg::getTextContent)
                      .anySatisfy(text -> assertThat(text).contains("承接任务偏好样本"));
                  return text();
                }));
    var history =
        HistoryWindow.freeze(
            List.of(
                new com.donts.backend.agent.domain.task.model.ConversationExchange(
                    "old", "更早的产品方案", "产品方案"),
                new com.donts.backend.agent.domain.task.model.ConversationExchange(
                    "previous", previousGoal, "一份周报"),
                new com.donts.backend.agent.domain.task.model.ConversationExchange(
                    "continued", "沿用刚才那份", "周报新版本")));
    var input = runInput(currentSnapshot()).toBuilder().history(history).goal("接着写。").build();
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            memory,
            currentCandidateTools(),
            ArtifactFixtures.tools());

    assertThat(
            engine.execute(
                input,
                textOnlySink(ignored -> {}),
                () -> true,
                CurrentEngineFixtures.completeDelivery()))
        .isInstanceOf(EngineRunResult.Completed.class);
    verify(memory).recall(lease, previousGoal);
  }

  @Test
  void engineReadsFrozenCatalogAndNeverStartsUnadmittedSandbox() {
    Set<String> frozen = new HashSet<>(EXPECTED);
    frozen.removeAll(
        Set.of(
            "list_connection_tools",
            "query_connection",
            "list_connection_actions",
            "prepare_connection_action",
            "prepare_document_artifact",
            "inspect_document_artifact"));
    frozen.addAll(
        Set.of("revise_document_candidate", "discard_document_candidate", "read_execution_result"));
    var snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task")
            .admissionGoalRevision(1)
            .toolNames(frozen)
            .askToolNames(Set.of("apply_document_candidate", "create_capture_note"))
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(false)
            .executionInputs(
                com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
            .build();
    var sandbox =
        mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class);
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any()))
        .thenReturn(
            model(
                (messages, tools) -> {
                  assertThat(tools)
                      .extracting(ToolSchema::getName)
                      .containsExactlyInAnyOrderElementsOf(frozen)
                      .doesNotContain("delegate_tasks");
                  assertThat(messages.getFirst().getTextContent()).doesNotContain("只有远端工作区");
                  return text();
                }));
    var memory = mock(PersonalMemoryStore.class);
    var engine = engine(factory, sandbox, memory, currentCandidateTools(), currentArtifactTools());
    RunInput input = runInput(snapshot);
    EngineRunResult result =
        engine.execute(
            input,
            textOnlySink(ignored -> {}),
            () -> true,
            CurrentEngineFixtures.completeDelivery());
    assertThat(result).isInstanceOf(EngineRunResult.Completed.class);
    assertThat(((EngineRunResult.Completed) result).candidateAnswer()).isEqualTo("统一回答");
    verifyNoInteractions(sandbox);

    Toolkit newlyAvailable = new Toolkit();
    newlyAvailable.registerTool(
        new SchemaOnlyTool("tavily_search", "newly available", Map.of("type", "object")));
    when(tavily.toolkit(any(), any())).thenReturn(newlyAvailable);
    EngineRunResult second =
        engine.execute(
            input,
            textOnlySink(ignored -> {}),
            () -> true,
            CurrentEngineFixtures.completeDelivery());
    assertThat(((EngineRunResult.Completed) second).candidateAnswer()).isEqualTo("统一回答");

    RunInput missingSnapshot = input.toBuilder().capabilities(null).build();
    assertThatThrownBy(
            () ->
                engine.execute(
                    missingSnapshot,
                    textOnlySink(ignored -> {}),
                    () -> true,
                    CurrentEngineFixtures.completeDelivery()))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("Invalid task execution snapshot");
  }

  @Test
  void admittedCatalogCanOmitUnavailableMcpAndArtifactTools() {
    Toolkit restricted = toolkit();
    for (String name :
        List.of(
            "list_connection_tools",
            "query_connection",
            "list_connection_actions",
            "prepare_connection_action",
            "prepare_document_artifact",
            "inspect_document_artifact",
            "revise_document_artifact",
            "discard_document_artifact")) {
      restricted.removeTool(name);
    }
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task")
            .admissionGoalRevision(1)
            .toolNames(Set.copyOf(restricted.getToolNames()))
            .askToolNames(Set.of("apply_document_candidate", "create_capture_note"))
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(false)
            .executionInputs(
                com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
            .build();
    var middleware = middleware(snapshot);
    try (var harness =
        HarnessFactory.agent(
            model((messages, tools) -> text()),
            new InMemoryAgentStateStore(),
            restricted,
            middleware,
            snapshot)) {
      assertThat(harness.getToolkit().getToolNames())
          .contains("search_knowledge")
          .doesNotContain("query_connection", "prepare_document_artifact");
    }
  }

  @Test
  void fixedCatalogReservesEveryAllowedToolAndRejectsHostAndLegacyPlanTools() {
    CapabilitySnapshot snapshot = currentSnapshot();
    var middleware = middleware(snapshot);
    var calls = new AtomicInteger();
    Set<String> allowed = new HashSet<>(currentNames());
    allowed.remove("read_execution_result");
    for (String name : allowed) {
      var input = new ActingInput(List.of(call(name)));
      middleware
          .onActing(
              null,
              RuntimeContext.builder().userId("owner").sessionId("run").build(),
              input,
              next -> {
                calls.incrementAndGet();
                return Flux.empty();
              })
          .blockLast();
      verify(budgets)
          .reserveTool(eq(lease), eq(name), anyString(), anyString(), anyBoolean(), anyBoolean());
    }
    assertThat(calls).hasValue(allowed.size());
    clearInvocations(budgets);
    for (String name : List.of("plan_enter", "plan_write", "shell", "unknown_tool")) {
      var input = new ActingInput(List.of(call(name)));
      assertThatThrownBy(
              () -> middleware.onActing(null, null, input, next -> Flux.empty()).blockLast())
          .isInstanceOf(IllegalStateException.class)
          .hasMessage("Tool ACL denied");
    }
    verifyNoInteractions(budgets);
  }

  @Test
  void lostLeaseCancelsBeforeReservingOrExecutingAnyTool() {
    var middleware =
        new TaskExecutionMiddleware(
            budgets,
            history,
            lease,
            policy,
            currentSnapshot(),
            () -> false,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of());
    var dispatched = new java.util.concurrent.atomic.AtomicBoolean();
    var input = new ActingInput(List.of(call("search_knowledge")));
    var context = RuntimeContext.builder().userId("owner").sessionId("run").build();
    assertThatThrownBy(
            () ->
                middleware
                    .onActing(
                        null,
                        context,
                        input,
                        next -> {
                          dispatched.set(true);
                          return Flux.empty();
                        })
                    .blockLast())
        .isInstanceOf(java.util.concurrent.CancellationException.class);
    assertThat(dispatched).isFalse();
    verifyNoInteractions(budgets);
  }

  @Test
  void harnessExposesExactCatalogAndVerbatimSystemPromptWithoutConnectionGrants() {
    CapabilitySnapshot snapshot = currentSnapshot();
    var model =
        model(
            (messages, tools) -> {
              assertThat(messages.getFirst().getTextContent())
                  .contains(AgentPrompt.PERSONAL_AGENT_V2.text());
              assertThat(tools)
                  .extracting(ToolSchema::getName)
                  .containsExactlyInAnyOrderElementsOf(currentNames());
              return text();
            });
    var middleware = middleware(snapshot);
    try (var harness =
        HarnessFactory.agent(
            model, new InMemoryAgentStateStore(), toolkit(), middleware, snapshot)) {
      assertThat(AgentToolCatalog.ALL_NAMES)
          .containsAll(currentNames())
          .containsAll(TavilyOperation.NAMES);
      assertThat(harness.getToolkit().getToolNames())
          .containsExactlyInAnyOrderElementsOf(currentNames());
      var events =
          harness
              .streamEvents("目标", RuntimeContext.builder().userId("owner").sessionId("run").build())
              .collectList()
              .block(Duration.ofSeconds(10));
      assertThat(events).anyMatch(e -> e instanceof AgentResultEvent);
    }
    Toolkit missing = toolkit();
    missing.removeTool("read_capture");
    assertThatThrownBy(
            () ->
                HarnessFactory.agent(
                    model, new InMemoryAgentStateStore(), missing, middleware, snapshot))
        .isInstanceOf(IllegalStateException.class);
    Toolkit extra = toolkit();
    extra.registerTool(new SchemaOnlyTool("shell", "denied", Map.of("type", "object")));
    assertThatThrownBy(
            () ->
                HarnessFactory.agent(
                    model, new InMemoryAgentStateStore(), extra, middleware, snapshot))
        .isInstanceOf(IllegalStateException.class);
  }

  @Test
  void allWritesSuspendForProductApprovalBeforeAnyToolExecutes() {
    CapabilitySnapshot snapshot = currentSnapshot();
    for (String name : WRITES) {
      Model model =
          model(
              (messages, tools) ->
                  ChatResponse.builder()
                      .content(List.of(call(name)))
                      .finishReason("tool_calls")
                      .build());
      var middleware = middleware(snapshot);
      try (var harness =
          HarnessFactory.agent(
              model, new InMemoryAgentStateStore(), toolkit(), middleware, snapshot)) {
        var events =
            harness
                .streamEvents(
                    "目标", RuntimeContext.builder().userId("owner").sessionId("run").build())
                .collectList()
                .block(Duration.ofSeconds(10));
        assertThat(events).filteredOn(e -> e instanceof RequireUserConfirmEvent).hasSize(1);
      }
    }
    verifyNoInteractions(approvals);
  }

  @Test
  void readToolsExecuteWithoutConfirmation() {
    CapabilitySnapshot snapshot = currentSnapshot();
    var calls = new AtomicInteger();
    when(search.search(eq("owner"), any())).thenReturn(List.of());
    Model model =
        model(
            (messages, tools) ->
                calls.getAndIncrement() == 0
                    ? ChatResponse.builder()
                        .content(
                            List.of(
                                ToolUseBlock.builder()
                                    .id("search")
                                    .name("search_knowledge")
                                    .content("{\"q\":\"目标\"}")
                                    .input(Map.of("q", "目标"))
                                    .build()))
                        .finishReason("tool_calls")
                        .build()
                    : text());
    var middleware = middleware(snapshot);
    try (var harness =
        HarnessFactory.agent(
            model, new InMemoryAgentStateStore(), toolkit(), middleware, snapshot)) {
      var events =
          harness
              .streamEvents("目标", RuntimeContext.builder().userId("owner").sessionId("run").build())
              .collectList()
              .block(Duration.ofSeconds(10));
      assertThat(events)
          .noneMatch(e -> e instanceof RequireUserConfirmEvent)
          .anyMatch(e -> e instanceof AgentResultEvent);
    }
    verify(search).search(eq("owner"), any());
  }

  @Test
  void awaitingDecisionDeliveryCheckReturnsPausedForDecision() {
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any())).thenReturn(model((messages, tools) -> text()));
    var memory = mock(PersonalMemoryStore.class);
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            memory,
            currentCandidateTools(),
            ArtifactFixtures.tools());
    EngineRunResult outcome =
        engine.execute(
            runInput(currentSnapshot()),
            textOnlySink(ignored -> {}),
            () -> true,
            () ->
                new DeliveryAssessment(
                    DeliveryVerdict.AWAITING_DECISION, List.of(), "统一回答", null, null));
    assertThat(outcome).isInstanceOf(EngineRunResult.PausedForDecision.class);
  }

  @Test
  void needsWorkDeliveryCheckGetsAtMostOneSystemCorrectionBeforeReturningCandidateAnswer() {
    var requests = new AtomicInteger();
    var factory = mock(AgentModelFactory.class);
    String retryHint = "请调用 apply_document_candidate 提交修改。";
    when(factory.createBound(any()))
        .thenReturn(
            model(
                (messages, tools) -> {
                  if (requests.incrementAndGet() == 2) {
                    assertThat(messages.getLast().getRole()).isEqualTo(MsgRole.SYSTEM);
                    assertThat(messages.getLast().getTextContent()).isEqualTo(retryHint);
                  }
                  return text();
                }));
    var memory = mock(PersonalMemoryStore.class);
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            memory,
            currentCandidateTools(),
            ArtifactFixtures.tools());
    EngineRunResult outcome =
        engine.execute(
            runInput(currentSnapshot()),
            textOnlySink(ignored -> {}),
            () -> true,
            () ->
                new DeliveryAssessment(
                    DeliveryVerdict.NEEDS_WORK,
                    List.of(),
                    "统一回答",
                    retryHint,
                    "document_candidate_pending"));
    assertThat(requests).hasValue(2);
    verify(streams, times(1)).retryAnswer(lease);
    assertThat(outcome).isInstanceOf(EngineRunResult.Completed.class);
    assertThat(((EngineRunResult.Completed) outcome).candidateAnswer()).isEqualTo("统一回答");
  }

  @Test
  void directModelAnswerUsesOneRequest() {
    var count = new AtomicInteger();
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any()))
        .thenReturn(
            model(
                (messages, tools) -> {
                  count.incrementAndGet();
                  assertThat(tools)
                      .extracting(ToolSchema::getName)
                      .containsExactlyInAnyOrderElementsOf(currentNames());
                  return text();
                }));
    var memory = mock(PersonalMemoryStore.class);
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            memory,
            currentCandidateTools(),
            currentArtifactTools());
    EngineRunResult result =
        engine.execute(
            runInput(currentSnapshot()),
            textOnlySink(ignored -> {}),
            () -> true,
            CurrentEngineFixtures.completeDelivery());
    assertThat(((EngineRunResult.Completed) result).candidateAnswer()).isEqualTo("统一回答");
    assertThat(count).hasValue(1);
    assertThat(
            mockingDetails(history).getInvocations().stream()
                .filter(invocation -> invocation.getMethod().getName().equals("progress"))
                .map(invocation -> invocation.getArgument(1, String.class)))
        .contains("model");
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.CsvSource({
    "true,true,true",
    "true,false,true",
    "false,false,true",
    "true,false,false"
  })
  void replansOneTruncatedToolCallOnlyAfterCompletedWork(
      boolean priorWork, boolean secondAttemptCompletes, boolean toolOutput) {
    when(search.search(anyString(), any())).thenReturn(List.of());
    var factory = mock(AgentModelFactory.class);
    var gemini = mock(io.agentscope.extensions.model.gemini.GeminiChatModel.class);
    when(factory.createBound(any())).thenReturn(gemini);
    var requests = new ArrayList<List<Msg>>();
    var truncated =
        ToolUseBlock.builder()
            .id("truncated")
            .name("search_knowledge")
            .input(Map.of("q", "never-dispatch"))
            .content("{\"q\":\"never-dispatch\"}")
            .build();
    var searchCall =
        ToolUseBlock.builder()
            .id("completed")
            .name("search_knowledge")
            .input(Map.of("q", "topic"))
            .content("{\"q\":\"topic\"}")
            .build();
    when(gemini.stream(anyList(), anyList(), any()))
        .thenAnswer(
            invocation -> {
              List<Msg> messages = invocation.getArgument(0);
              requests.add(messages);
              if (priorWork && requests.size() == 1) {
                return Flux.just(new ChatResponse(null, List.of(searchCall), null, null, "STOP"));
              }
              if (secondAttemptCompletes && requests.size() == 3) {
                return Flux.just(
                    new ChatResponse(
                        null,
                        List.of(TextBlock.builder().text("完成回答").build()),
                        null,
                        null,
                        "STOP"));
              }
              return Flux.just(
                  new ChatResponse(
                      null, toolOutput ? List.of(truncated) : List.of(), null, null, null),
                  new ChatResponse(null, List.of(), null, null, "MAX_TOKENS"));
            });
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            mock(PersonalMemoryStore.class),
            currentCandidateTools(),
            currentArtifactTools());
    Supplier<EngineRunResult> execute =
        () ->
            engine.execute(
                runInput(currentSnapshot()),
                textOnlySink(ignored -> {}),
                () -> true,
                CurrentEngineFixtures.completeDelivery());

    if (secondAttemptCompletes) {
      assertThat(execute.get())
          .isInstanceOfSatisfying(
              EngineRunResult.Completed.class,
              completed -> assertThat(completed.candidateAnswer()).isEqualTo("完成回答"));
    } else {
      assertThatThrownBy(execute::get)
          .isInstanceOf(
              com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException
                  .class);
    }
    assertThat(requests).hasSize(priorWork ? (toolOutput ? 3 : 2) : 1);
    verify(search, times(priorWork ? 1 : 0)).search(eq("owner"), any());
    var bindings =
        org.mockito.ArgumentCaptor.forClass(
            com.donts.backend.agent.application.model.dto.ModelRequestBinding.class);
    verify(factory, times(requests.size())).createBound(bindings.capture());
    assertThat(bindings.getAllValues())
        .extracting(com.donts.backend.agent.application.model.dto.ModelRequestBinding::requestId)
        .doesNotHaveDuplicates();
    if (priorWork && toolOutput) {
      List<Msg> recovery = requests.getLast();
      assertThat(recovery)
          .extracting(Msg::getTextContent)
          .anySatisfy(text -> assertThat(text).contains("上一轮工具调用因输出长度限制被截断，尚未执行"));
      assertThat(recovery.stream().flatMap(msg -> msg.getContent().stream()))
          .filteredOn(ToolResultBlock.class::isInstance)
          .singleElement()
          .satisfies(block -> assertThat(((ToolResultBlock) block).getId()).isEqualTo("completed"));
      assertThat(recovery.stream().flatMap(msg -> msg.getContent().stream()))
          .filteredOn(ToolUseBlock.class::isInstance)
          .singleElement()
          .satisfies(block -> assertThat(((ToolUseBlock) block).getId()).isEqualTo("completed"));
    }
  }

  @Test
  void nativeToolPreparationIsVisibleBeforeTheActingBudgetIsReserved() {
    when(search.search(anyString(), any())).thenReturn(List.of());
    doAnswer(
            invocation -> {
              assertThat(
                      mockingDetails(history).getInvocations().stream()
                          .filter(call -> call.getMethod().getName().equals("progress"))
                          .map(call -> call.getArgument(1, String.class)))
                  .contains("preparing:search_knowledge");
              return null;
            })
        .when(budgets)
        .reserveTool(
            eq(lease),
            eq("search_knowledge"),
            anyString(),
            anyString(),
            anyBoolean(),
            anyBoolean());
    var calls = new AtomicInteger();
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any()))
        .thenReturn(
            model(
                (messages, tools) ->
                    calls.getAndIncrement() == 0
                        ? ChatResponse.builder()
                            .content(
                                List.of(
                                    ToolUseBlock.builder()
                                        .id("search")
                                        .name("search_knowledge")
                                        .input(Map.of("query", "topic"))
                                        .content("{\"query\":\"topic\"}")
                                        .build()))
                            .finishReason("tool_calls")
                            .build()
                        : text()));
    var memory = mock(PersonalMemoryStore.class);
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            memory,
            currentCandidateTools(),
            currentArtifactTools());
    EngineRunResult result =
        engine.execute(
            runInput(currentSnapshot()),
            textOnlySink(ignored -> {}),
            () -> true,
            CurrentEngineFixtures.completeDelivery());
    assertThat(((EngineRunResult.Completed) result).candidateAnswer()).isEqualTo("统一回答");
    verify(budgets)
        .reserveTool(
            eq(lease),
            eq("search_knowledge"),
            anyString(),
            anyString(),
            anyBoolean(),
            anyBoolean());
  }

  @Test
  void nativeSdkLoopSendsThinkingAndTextThroughTheOrderedStreamSink() {
    var observed = new ArrayList<String>();
    var factory = mock(AgentModelFactory.class);
    Model scripted =
        new Model() {
          public String getModelName() {
            return "deterministic";
          }

          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            return Flux.just(
                ChatResponse.builder()
                    .content(List.of(ThinkingBlock.builder().thinking("先思考").build()))
                    .build(),
                ChatResponse.builder()
                    .content(List.of(ThinkingBlock.builder().thinking("再检查").build()))
                    .build(),
                text());
          }
        };
    when(factory.createBound(any())).thenReturn(scripted);
    var memory = mock(PersonalMemoryStore.class);
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            memory,
            currentCandidateTools(),
            currentArtifactTools());
    var answerDeltas = new StringBuilder();
    EngineRunResult result =
        engine.execute(
            runInput(currentSnapshot()),
            new StreamSink() {
              @Override
              public void accept(String text) {
                observed.add("message_delta:" + text);
                answerDeltas.append(text);
              }

              @Override
              public void thinking(String text) {
                observed.add("thinking_delta:" + text);
              }

              @Override
              public void boundary() {
                observed.add("boundary");
              }
            },
            () -> true,
            CurrentEngineFixtures.completeDelivery());
    assertThat(observed).contains("boundary");
    assertThat(observed.stream().filter(value -> !value.equals("boundary")).toList())
        .containsExactly("thinking_delta:先思考", "thinking_delta:再检查", "message_delta:统一回答");
    verify(streams, never()).thinking(eq(lease), anyString());
    assertThat(((EngineRunResult.Completed) result).candidateAnswer()).isEqualTo("统一回答");
    assertThat(answerDeltas.toString()).isEqualTo("统一回答");
  }

  @Test
  void changedGoalUsesSeparateCheckpointForUnifiedWriteApproval() {
    assertThat(FencedAgentStateStore.checkpointId(lease.toBuilder().goalRevision(2).build()))
        .isEqualTo("task:goal:2");
  }

  @Test
  void nativeReasoningSummaryBecomesAThinkingEvent() {
    var thinking = new ArrayList<String>();
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any()))
        .thenReturn(
            model(
                (messages, tools) ->
                    ChatResponse.builder()
                        .content(
                            List.of(
                                ThinkingBlock.builder().thinking("先看材料").build(),
                                TextBlock.builder().text("统一回答").build()))
                        .finishReason("stop")
                        .build()));
    var memory = mock(PersonalMemoryStore.class);
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            memory,
            currentCandidateTools(),
            currentArtifactTools());
    EngineRunResult result =
        engine.execute(
            runInput(currentSnapshot()),
            new StreamSink() {
              @Override
              public void accept(String text) {}

              @Override
              public void thinking(String text) {
                thinking.add(text);
              }

              @Override
              public void boundary() {}
            },
            () -> true,
            CurrentEngineFixtures.completeDelivery());
    assertThat(((EngineRunResult.Completed) result).candidateAnswer()).isEqualTo("统一回答");
    assertThat(thinking).containsExactly("先看材料");
  }
}
