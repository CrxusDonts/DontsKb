package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.artifact.BlockSources;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.DocumentArtifactStore;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.execution.dto.DeliveryProgress;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.tool.OpenReferenceToolHandler;
import com.donts.backend.agent.application.execution.tool.SearchReferencesToolHandler;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.MaterialCards;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.application.tavily.port.TavilyResearchStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.AnswerRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.domain.task.model.EditRequirement;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.OutputRequirement;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.approval.UserInputTools;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.checkpoint.*;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentReadTools;
import com.donts.backend.agent.infrastructure.engine.mcp.*;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.agent.infrastructure.sandbox.E2bSessionBridge;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkillProjector;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.*;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.*;
import io.agentscope.core.message.*;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.model.*;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.SchemaOnlyTool;
import io.agentscope.core.tool.ToolCallParam;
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
          "search_references",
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
    when(budgets.canReserveOutputTokens(any(), anyInt())).thenReturn(true);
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
    return currentArtifactTools(
        mock(BlockSources.class), mock(DocumentArtifacts.class),
        mock(MaterialContentReader.class), mock(ModelReferences.class));
  }

  private ArtifactTools currentArtifactTools(
      BlockSources sources,
      DocumentArtifacts artifacts,
      MaterialContentReader materialContent,
      ModelReferences refs) {
    return new ArtifactTools(
        new com.donts.backend.agent.infrastructure.engine.contentedit.BlockSourceTool(
            sources, fence, Schedulers.immediate()),
        artifacts,
        sources,
        materialContent,
        fence,
        materialStore,
        Schedulers.immediate(),
        mock(com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals.class),
        refs,
        mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
        ModelToolCallFixtures.memory());
  }

  private AgentScopeEngine engine(
      AgentModelFactory factory,
      com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution sandbox,
      PersonalMemoryStore memory,
      CandidateToolFixtures candidates,
      ArtifactTools artifacts) {
    return engine(factory, sandbox, memory, candidates, artifacts, new InMemoryAgentStateStore());
  }

  private AgentScopeEngine engine(
      AgentModelFactory factory,
      com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution sandbox,
      PersonalMemoryStore memory,
      CandidateToolFixtures candidates,
      ArtifactTools artifacts,
      InMemoryAgentStateStore checkpoint) {
    var selections = mock(com.donts.backend.agent.application.model.TaskModelSelections.class);
    when(selections.initialOptions(any(), any()))
        .thenReturn(com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults());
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
    var references = mock(com.donts.backend.agent.application.conversation.OpenReference.class);
    var approvals = mock(ApprovalStore.class);
    var dispatcher =
        candidates.dispatcher(
            budgets,
            history,
            approvals,
            new OpenReferenceToolHandler(references),
            new SearchReferencesToolHandler(references));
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
        checkpoint,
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
        null,
        null,
        null,
        AgentTracer.noop());
  }

  Toolkit toolkit() {
    Toolkit kit = knowledge.toolkit(lease);
    for (String name : List.of("open_reference", "search_references")) {
      kit.registerTool(
          new SchemaOnlyTool(name, "fixture", Map.of("type", "object", "properties", Map.of())));
    }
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
        Set.of(),
        null);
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
    when(factory.createBound(any(), any()))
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
    when(factory.createBound(any(), any()))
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
            Set.of(),
            null);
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
      assertThat(TaskToolCatalog.NON_SANDBOX_TOOLS)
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
  void captureReadUsesTheFirstPageByDefaultAndRejectsInvalidOffsetsBeforeReading() {
    String captureId = UUID.randomUUID().toString();
    String key = MaterialView.CAPTURE_PREFIX + captureId;
    when(materials.read(lease, key, 0)).thenReturn(new MaterialPage(null, 0, "正文", null));
    var tool = capture.toolkit(lease).getTool("read_capture");
    Map<String, Object> first = Map.of("captureId", captureId);
    var call = ToolUseBlock.builder().id("first-page").name("read_capture").input(first).build();
    var param = ToolCallParam.builder().toolUseBlock(call).input(first).build();
    assertThat(tool.callAsync(param).block().getOutput().toString()).contains("正文");
    var invalid =
        ToolCallParam.builder(param).input(Map.of("captureId", captureId, "offset", -1)).build();
    var error = tool.callAsync(invalid).block();
    assertThat(error.getState()).isEqualTo(ToolResultState.ERROR);
    assertThat(error.getOutput().toString()).contains("offset");
    verify(materials).read(lease, key, 0);
    verifyNoMoreInteractions(materials);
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
    when(factory.createBound(any(), any())).thenReturn(model((messages, tools) -> text()));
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
            answer -> new DeliveryProgress(DeliveryVerdict.AWAITING_DECISION, null, null, false));
    assertThat(outcome).isInstanceOf(EngineRunResult.PausedForDecision.class);
  }

  @Test
  void needsWorkDeliveryCheckGetsAtMostOneSystemCorrectionBeforeReturningCandidateAnswer() {
    var requests = new AtomicInteger();
    var factory = mock(AgentModelFactory.class);
    String retryHint = "请调用 apply_document_candidate 提交修改。";
    when(factory.createBound(any(), any()))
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
            answer -> new DeliveryProgress(DeliveryVerdict.NEEDS_WORK, retryHint, null, false));
    assertThat(requests).hasValue(2);
    verify(streams, times(1)).retryAnswer(lease);
    assertThat(outcome).isInstanceOf(EngineRunResult.Completed.class);
    assertThat(((EngineRunResult.Completed) outcome).candidateAnswer()).isEqualTo("统一回答");
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(booleans = {true, false})
  void verifiesEachCandidateAndRetractsOnlyAnswersWithoutReadingEvidence(boolean repair) {
    String documentId = UUID.randomUUID().toString();
    String materialId = UUID.randomUUID().toString();
    var page =
        new MaterialPage(
            MaterialView.builder().id(materialId).documentId(documentId).title("合成材料").build(),
            0,
            "合成正文",
            null);
    Set<String> read = new HashSet<>();
    when(materialStore.readMaterialIds(lease.ownerId(), lease.taskId(), lease.goalRevision()))
        .thenAnswer(ignored -> Set.copyOf(read));
    when(materials.read(lease, documentId, 0))
        .thenAnswer(
            ignored -> {
              read.add(materialId);
              return page;
            });
    var delivery =
        new TaskDelivery(
            tasks,
            mock(ApprovalStore.class),
            mock(WorkspaceOutputStore.class),
            mock(DocumentCandidateStore.class),
            mock(DocumentArtifactStore.class),
            mock(TavilyResearchStore.class),
            materialStore,
            fence);
    var requests = new AtomicInteger();
    String link = "[材料](dontskb-material:" + materialId + ")";
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any(), any()))
        .thenReturn(
            model(
                (messages, tools) -> {
                  int call = requests.incrementAndGet();
                  if (call == 2) {
                    assertThat(messages.getLast().getRole()).isEqualTo(MsgRole.SYSTEM);
                    assertThat(messages.getLast().getTextContent())
                        .contains(materialId, "open_reference", "read_document");
                    if (repair) {
                      return ChatResponse.builder()
                          .finishReason("tool_calls")
                          .content(
                              List.of(
                                  ToolUseBlock.builder()
                                      .id("repair-read")
                                      .name("read_document")
                                      .input(Map.of("documentId", documentId))
                                      .build()))
                          .build();
                    }
                  }
                  return ChatResponse.builder()
                      .finishReason("stop")
                      .content(
                          List.of(
                              TextBlock.builder().text((call == 1 ? "首次" : "修订") + link).build()))
                      .build();
                }));
    var engine =
        engine(
            factory,
            mock(SandboxExecution.class),
            mock(PersonalMemoryStore.class),
            currentCandidateTools(),
            currentArtifactTools());
    var input = runInput(currentSnapshot());
    var candidates = new ArrayList<String>();
    var outcome =
        engine.execute(
            input,
            textOnlySink(ignored -> {}),
            () -> true,
            candidate -> {
              candidates.add(candidate);
              return delivery.assessProgress(input, candidate);
            });
    assertThat(candidates).containsExactly("首次" + link, "修订" + link);
    var assessment = delivery.assess(input, outcome);
    var answerTraces =
        mockingDetails(history).getInvocations().stream()
            .filter(invocation -> invocation.getMethod().getName().equals("toolExecution"))
            .map(
                invocation ->
                    invocation.getArgument(
                        1,
                        com.donts.backend.agent.application.execution.dto.ExecutionItemDetail
                            .class))
            .filter(detail -> detail.item().kind().equals("message"))
            .toList();
    assertThat(answerTraces)
        .extracting(detail -> detail.item().preview())
        .containsExactlyElementsOf(repair ? List.of("修订" + link) : List.of());
    verify(streams, times(repair ? 1 : 2)).discardAnswer(lease);
    verify(streams, never()).retryAnswer(lease);
    assertThat(requests).hasValue(repair ? 3 : 2);
    if (repair) {
      assertThat(assessment.verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
      assertThat(assessment.answer()).isEqualTo("修订" + link);
    } else {
      assertThat(assessment.verdict()).isEqualTo(DeliveryVerdict.BLOCKED);
      assertThat(assessment.blockerCode()).isEqualTo("answer_citations_unverified");
      assertThat(assessment.answer()).isNull();
    }
  }

  @Test
  void directModelAnswerUsesOneRequest() {
    var count = new AtomicInteger();
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any(), any()))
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
    "bound,patch",
    "bound,ignored-schema",
    "bound,wrong-source",
    "bound,text",
    "implicit,patch",
    "implicit,ignored-schema",
    "new-file,answer",
    "multiple-blocks,answer",
    "five-sources,lookup-edit",
    "five-sources,lookup-answer",
    "five-sources,lookup-repeat",
    "five-sources,lookup-limit",
    "five-sources,lookup-truncated",
    "five-sources,lookup-twice-edit",
    "unknown-tool,lookup-answer",
    "unknown-tool,lookup-write",
    "unrelated-document,answer",
    "known-different-path,answer"
  })
  void writeTruncationKeepsTheLocalEditAvailableThroughReadOnlyLookups(
      String target, String recoveryAction) throws Exception {
    boolean genericTool = target.equals("unknown-tool");
    boolean newFile = recoveryAction.equals("lookup-write");
    boolean afterLookup = genericTool || target.equals("five-sources");
    boolean multipleBlocks = "multiple-blocks".equals(target);
    boolean knownDifferentPath = "known-different-path".equals(target);
    boolean exclusive = "bound".equals(target);
    boolean unrelatedDocument = "unrelated-document".equals(target);
    boolean newOutput = "new-file".equals(target);
    IncompleteModelOutputException.Reason expectedFailure =
        switch (recoveryAction) {
          case "ignored-schema", "wrong-source", "text" ->
              IncompleteModelOutputException.Reason.UNEXPECTED_TOOL_CALL;
          case "lookup-repeat", "lookup-limit" ->
              IncompleteModelOutputException.Reason.RECOVERY_NO_PROGRESS;
          case "lookup-truncated" -> IncompleteModelOutputException.Reason.MAX_TOKENS;
          default -> null;
        };
    String original = "<h1>Old</h1>";
    String document = "11111111-1111-4111-8111-111111111111";
    String block = "22222222-2222-4222-8222-222222222222";
    String anotherBlock = "33333333-3333-4333-8333-333333333333";
    List<String> blocks =
        afterLookup
            ? List.of(
                block,
                anotherBlock,
                "44444444-4444-4444-8444-444444444444",
                "55555555-5555-4555-8555-555555555555",
                "66666666-6666-4666-8666-666666666666")
            : multipleBlocks ? List.of(block, anotherBlock) : List.of(block);
    String lookup = "{\"functionCall\":{\"name\":\"list_files\",\"args\":{\"path\":\".\"}}}";
    String answer = "{\"text\":\"恢复完成\"}";
    List<String> replies = new ArrayList<>();
    replies.add(
        blocks.stream()
            .map(
                id ->
                    JsonUtils.toJson(
                        Map.of(
                            "functionCall",
                            Map.of(
                                "name",
                                "read_block_source",
                                "args",
                                Map.of(
                                    "documentId",
                                    document,
                                    "blockId",
                                    id,
                                    "expectedRevision",
                                    3)))))
            .collect(java.util.stream.Collectors.joining(",")));
    String partialWrite = "{\"functionCall\":{\"name\":\"write_file\"}}";
    if (genericTool) {
      // With two partial calls the runtime cannot bind either as the intended target.
      replies.add(partialWrite + ",{\"functionCall\":{\"name\":\"ask_user\"}}");
    } else {
      replies.add(
          knownDifferentPath
              ? "{\"functionCall\":{\"name\":\"write_file\",\"args\":{\"path\":\"new-file.html\"}}}"
              : partialWrite);
    }
    if (afterLookup) {
      replies.add(lookup);
    }
    if (genericTool) {
      replies.add("{\"functionCall\":{\"name\":\"glob_files\",\"args\":{\"pattern\":\"*.md\"}}}");
    } else if ("lookup-limit".equals(recoveryAction)) {
      for (String directory : List.of("outputs", "drafts")) {
        replies.add(
            JsonUtils.toJson(
                Map.of(
                    "functionCall",
                    Map.of("name", "list_files", "args", Map.of("path", directory)))));
      }
    } else if ("lookup-twice-edit".equals(recoveryAction)) {
      replies.add("{\"functionCall\":{\"name\":\"list_files\",\"args\":{\"path\":\"outputs\"}}}");
    }
    replies.add(
        switch (recoveryAction) {
          case "lookup-write" ->
              "{\"functionCall\":{\"name\":\"write_file\",\"args\":{\"path\":\"summary.md\",\"content\":\"New summary\"}}}";
          case "lookup-repeat" -> lookup;
          case "lookup-limit" ->
              "{\"functionCall\":{\"name\":\"glob_files\",\"args\":{\"pattern\":\"*.svg\"}}}";
          case "lookup-truncated", "ignored-schema" ->
              "{\"functionCall\":{\"name\":\"write_file\",\"args\":{\"path\":\"report.html\",\"content\":\"replayed\"}}}";
          case "patch", "lookup-edit", "lookup-twice-edit", "wrong-source" ->
              JsonUtils.toJson(
                  Map.of(
                      "functionCall",
                      Map.of(
                          "name",
                          "prepare_document_artifact",
                          "args",
                          Map.of(
                              "kind",
                              "html",
                              "sourceMaterialId",
                              "wrong-source".equals(recoveryAction)
                                  ? "wrong-source"
                                  : "stored-source",
                              "edits",
                              List.of(Map.of("oldText", "Old", "newText", "New"))))));
          default -> answer;
        });
    boolean edits = Set.of("patch", "lookup-edit", "lookup-twice-edit").contains(recoveryAction);
    if (edits || newFile) {
      replies.add(answer);
    }
    var requests = new java.util.concurrent.CopyOnWriteArrayList<String>();
    var server =
        com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/proxy",
        exchange -> {
          requests.add(
              new String(
                  exchange.getRequestBody().readAllBytes(),
                  java.nio.charset.StandardCharsets.UTF_8));
          int count = requests.size();
          String part = count <= replies.size() ? replies.get(count - 1) : answer;
          String finish =
              count == 2 || (count == 4 && "lookup-truncated".equals(recoveryAction))
                  ? "MAX_TOKENS"
                  : "STOP";
          byte[] body =
              ("data: {\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":["
                      + part
                      + "]},\"finishReason\":\""
                      + finish
                      + "\"}]}\n\n")
                  .getBytes(java.nio.charset.StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, body.length);
          try (var output = exchange.getResponseBody()) {
            output.write(body);
          }
        });
    server.start();
    try {
      var providerConfig =
          com.donts.backend.agent.application.model.dto.ModelConfiguration.builder()
              .ownerId("owner")
              .baseUrl("https://generativelanguage.googleapis.com")
              .modelName("gemini-flash-latest")
              .apiStyle("gemini")
              .useProxy(true)
              .enabled(true)
              .build();
      var proxy =
          new com.donts.backend.common.net.OutboundProxyConfig(
              "http://127.0.0.1:" + server.getAddress().getPort(), "test-proxy");
      var model =
          AgentModelFactory.buildModel(
              providerConfig,
              "test-key",
              512,
              null,
              null,
              java.time.Duration.ofSeconds(5),
              owner -> java.util.Optional.of(proxy));
      var factory = mock(AgentModelFactory.class);
      when(factory.createBound(any(), any())).thenReturn(model);
      var sources = mock(BlockSources.class);
      when(sources.read(eq(lease), eq(document), eq(block), eq(3L), isNull()))
          .thenReturn(
              Map.of(
                  "sourceMaterialId",
                  "stored-source",
                  "source",
                  original,
                  "editableArtifactKind",
                  "html"));
      for (String other : blocks.subList(1, blocks.size())) {
        when(sources.read(eq(lease), eq(document), eq(other), eq(3L), isNull()))
            .thenReturn(
                Map.of(
                    "sourceMaterialId",
                    "source-" + other,
                    "source",
                    "<h1>Other</h1>",
                    "editableArtifactKind",
                    "html"));
      }
      var artifacts = mock(DocumentArtifacts.class);
      var materialContent = mock(MaterialContentReader.class);
      var metadata =
          MaterialView.builder()
              .id("stored-source")
              .revision(3)
              .externalSource(
                  "document-block:"
                      + document
                      + ":"
                      + block
                      + ":3:html:"
                      + "a".repeat(64)
                      + ":true")
              .sha256(DocumentArtifacts.hash(original))
              .byteSize(original.length())
              .characters(original.length())
              .card(MaterialCards.documentBlock("文档", 3, original))
              .build();
      var frozen = new MaterialContent(metadata, original, null);
      when(materialStore.readMaterial("owner", "task", "stored-source")).thenReturn(frozen);
      when(materialContent.content("owner", frozen)).thenReturn(original);
      var ready =
          DocumentArtifact.builder()
              .id("artifact")
              .version(1)
              .kind(ArtifactKind.HTML)
              .state(ArtifactState.READY)
              .sourceHash(DocumentArtifacts.hash("<h1>New</h1>"))
              .build();
      when(artifacts.prepare(eq(lease), anyString(), any())).thenReturn(ready);
      var refs = mock(ModelReferences.class);
      var artifactRef =
          com.donts.backend.agent.application.content.dto.ModelReference.builder()
              .ref("opaque")
              .ownerId("owner")
              .kind("artifact")
              .taskId("task")
              .goalRevision(1)
              .objectId("artifact")
              .version(1)
              .digest(ready.sourceHash())
              .build();
      when(refs.issue(lease, "artifact", "artifact", 1, ready.sourceHash()))
          .thenReturn(artifactRef);
      var bridge = mock(E2bSessionBridge.class);
      if (afterLookup) {
        var session =
            mock(
                com.donts.backend.agent.infrastructure.sandbox.E2bRunSession.class,
                RETURNS_DEEP_STUBS);
        when(bridge.open(lease)).thenReturn(session);
        when(session.sandbox().getState().getWorkspaceSpec().getRoot())
            .thenReturn("/home/user/workspace");
        when(session.sandbox().exec(any(), anyString(), nullable(Integer.class)))
            .thenReturn(new io.agentscope.harness.agent.sandbox.ExecResult(0, "[]", "", false));
      }
      var files = mock(WorkspaceFiles.class);
      when(files.inputs(lease)).thenReturn(ExecutionInputs.empty());
      var sandbox =
          new SandboxExecution(
              bridge,
              files,
              mock(WorkspaceCheckpoints.class),
              mock(SandboxRuns.class),
              mock(SandboxSkillProjector.class),
              mock(SandboxRunArchives.class),
              null,
              null,
              null,
              null,
              null);
      var engine =
          engine(
              factory,
              sandbox,
              mock(PersonalMemoryStore.class),
              currentCandidateTools(),
              currentArtifactTools(sources, artifacts, materialContent, refs));
      Set<String> enabled = currentNames();
      enabled.addAll(AgentToolNames.SANDBOX_NAMES);
      var snapshot = currentSnapshot().toBuilder().sandboxEnabled(true).toolNames(enabled).build();
      List<DeliveryRequirement> requirements =
          switch (target) {
            case "five-sources", "unknown-tool" ->
                List.of(new AnswerRequirement("answer", 1L, "回答", true));
            case "new-file" ->
                List.of(new OutputRequirement("new", 1L, "report.html", "report.html", true));
            case "implicit" -> List.of();
            default ->
                List.of(
                    new EditRequirement(
                        "edit",
                        1L,
                        "修改已有作品",
                        unrelatedDocument ? "different-document" : document,
                        3L,
                        true));
          };
      var input = runInput(snapshot).toBuilder().deliveryRequirements(requirements).build();
      Supplier<EngineRunResult> execute =
          () ->
              engine.execute(
                  input,
                  textOnlySink(ignored -> {}),
                  () -> true,
                  CurrentEngineFixtures.completeDelivery());
      if (expectedFailure != null) {
        assertThatThrownBy(execute::get)
            .isInstanceOfSatisfying(
                IncompleteModelOutputException.class,
                error -> assertThat(error.getReason()).isEqualTo(expectedFailure));
      } else {
        assertThat(execute.get())
            .isInstanceOfSatisfying(
                EngineRunResult.Completed.class,
                result -> assertThat(result.candidateAnswer()).isEqualTo("恢复完成"));
      }
      assertThat(requests).hasSameSizeAs(replies);
      if (genericTool) {
        Map<?, ?> originalRequest = JsonUtils.fromJson(requests.getFirst(), Map.class);
        for (String request : requests.subList(2, 5)) {
          assertThat(request).contains(AgentPrompt.TRUNCATED_TOOL_RECOVERY.text());
          Map<?, ?> recoveredRequest = JsonUtils.fromJson(request, Map.class);
          for (String key : List.of("tools", "toolConfig", "generationConfig")) {
            assertThat((Object) recoveredRequest.get(key)).isEqualTo(originalRequest.get(key));
          }
        }
        if (newFile) {
          assertThat(requests.getLast())
              .contains("Written to", "summary.md")
              .doesNotContain(AgentPrompt.TRUNCATED_TOOL_RECOVERY.text());
        }
      } else if (afterLookup) {
        String decision = requests.get(3);
        assertThat(decision).contains("局部替换", "source-" + anotherBlock);
        Map<?, ?> json = JsonUtils.fromJson(decision, Map.class);
        assertThat(JsonUtils.toJson(json.get("tools")))
            .contains(
                "prepare_document_artifact",
                "ask_user",
                "apply_document_candidate",
                "\"name\":\"list_files\"")
            .doesNotContain("\"name\":\"write_file\"");
        if ("lookup-twice-edit".equals(recoveryAction)) {
          assertThat(requests.get(4)).contains("局部替换").doesNotContain("\"name\":\"write_file\"");
        }
      }
      assertThat(requests.get(1)).contains("\"name\":\"write_file\"");
      String recovered = requests.get(2);
      assertThat(recovered).contains("stored-source");
      if (genericTool || newOutput || knownDifferentPath || unrelatedDocument) {
        assertThat(recovered)
            .contains("\"name\":\"write_file\"", "\"name\":\"search_knowledge\"")
            .doesNotContain(AgentPrompt.TRUNCATED_ARTIFACT_EDIT_RECOVERY.text());
      } else {
        assertThat(recovered)
            .contains("局部替换", "oldText", "newText")
            .doesNotContain("\"name\":\"write_file\"");
        if (exclusive) {
          assertThat(recovered).doesNotContain("\"name\":\"search_knowledge\"");
        } else {
          assertThat(recovered).contains("\"name\":\"search_knowledge\"", "\"name\":\"execute\"");
        }
      }
      if (edits) {
        var command = org.mockito.ArgumentCaptor.forClass(ArtifactCommand.class);
        verify(artifacts).prepare(eq(lease), anyString(), command.capture());
        assertThat(command.getValue().source()).isEqualTo("<h1>New</h1>");
        assertThat(requests.getLast())
            .contains("\"name\":\"write_file\"", "\"name\":\"search_knowledge\"");
      } else {
        verifyNoInteractions(artifacts);
      }
      if (afterLookup) {
        verify(bridge).open(lease);
      } else {
        verifyNoInteractions(bridge);
      }
      for (String id : blocks) {
        verify(sources).read(eq(lease), eq(document), eq(id), eq(3L), isNull());
      }
    } finally {
      server.stop(0);
    }
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.CsvSource({
    "first,thinking,first",
    "saved,text,second",
    "first,tool,first",
    "saved,thinking,second",
    "saved,thinking,overwrite",
    "first,tool,batch"
  })
  void recoversOnePreviewUnitFromTheConfirmedCheckpoint(
      String checkpoint, String interruption, String action) throws Exception {
    var factory = mock(AgentModelFactory.class);
    var model = mock(io.agentscope.extensions.model.gemini.GeminiChatModel.class);
    when(factory.createBound(any(), any())).thenReturn(model);
    var bridge = mock(E2bSessionBridge.class);
    var session =
        mock(
            com.donts.backend.agent.infrastructure.sandbox.E2bRunSession.class, RETURNS_DEEP_STUBS);
    when(bridge.open(lease)).thenReturn(session);
    var remote = session.sandbox();
    when(remote.getState().getWorkspaceSpec().getRoot()).thenReturn("/home/user/workspace");
    when(remote.exec(any(), anyString(), nullable(Integer.class)))
        .thenReturn(new io.agentscope.harness.agent.sandbox.ExecResult(0, "[]", "", false));
    Map<String, byte[]> savedFiles = new java.util.concurrent.ConcurrentHashMap<>();
    doAnswer(
            invocation -> {
              String name =
                  java.nio.file.Path.of(invocation.getArgument(0, String.class))
                      .getFileName()
                      .toString();
              savedFiles.put(name, invocation.getArgument(1, byte[].class));
              return null;
            })
        .when(remote)
        .uploadFile(anyString(), any(byte[].class));
    when(remote.downloadFile(anyString()))
        .thenAnswer(
            invocation ->
                savedFiles.get(
                    java.nio.file.Path.of(invocation.getArgument(0, String.class))
                        .getFileName()
                        .toString()));
    var outputs = mock(WorkspaceOutputs.class);
    when(outputs.publishExplicit(eq(lease), nullable(String.class), anyString(), any(byte[].class)))
        .thenAnswer(
            invocation -> {
              String path = invocation.getArgument(2);
              byte[] bytes = invocation.getArgument(3);
              return com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView.builder()
                  .id("preview-" + path)
                  .workspacePath(path)
                  .size(bytes.length)
                  .version(1)
                  .build();
            });
    var files = mock(WorkspaceFiles.class);
    when(files.inputs(lease)).thenReturn(ExecutionInputs.empty());
    var sandbox =
        new SandboxExecution(
            bridge,
            files,
            mock(WorkspaceCheckpoints.class),
            mock(SandboxRuns.class),
            mock(SandboxSkillProjector.class),
            mock(SandboxRunArchives.class),
            outputs,
            null,
            null,
            null,
            null);
    var engine =
        engine(
            factory,
            sandbox,
            mock(PersonalMemoryStore.class),
            currentCandidateTools(),
            currentArtifactTools());
    var names = currentNames();
    names.addAll(AgentToolNames.SANDBOX_NAMES);
    var snapshot = currentSnapshot().toBuilder().sandboxEnabled(true).toolNames(names).build();
    var input =
        runInput(snapshot).toBuilder()
            .goal("制作两幅可预览的流程图")
            .deliveryRequirements(
                "text".equals(interruption)
                    ? List.of(new AnswerRequirement("answer", 1L, "回答", true))
                    : List.of(new OutputRequirement("result", 1L, "流程图", "one.svg", true)))
            .build();
    boolean staged = "saved".equals(checkpoint);
    String nextPath = "second".equals(action) ? "two.svg" : "one.svg";
    List<List<Msg>> requests = new ArrayList<>();
    when(model.stream(anyList(), anyList(), any()))
        .thenAnswer(
            invocation -> {
              requests.add(invocation.getArgument(0));
              int round = requests.size() - (staged ? 1 : 0);
              if (round == 0) {
                return Flux.just(
                    new ChatResponse(
                        null, List.of(previewFile("saved", "one.svg")), null, null, "STOP"));
              }
              if (round == 1) {
                ContentBlock fragment =
                    switch (interruption) {
                      case "tool" -> previewFile("discard", "discard.svg");
                      case "text" -> TextBlock.builder().text("我打算接下来").build();
                      default -> ThinkingBlock.builder().thinking("未完成的规划").build();
                    };
                return Flux.just(
                    new ChatResponse(null, List.of(fragment), null, null, null),
                    new ChatResponse(null, List.of(), null, null, "MAX_TOKENS"));
              }
              if (round == 2) {
                List<ContentBlock> calls = new ArrayList<>();
                calls.add(previewFile("next", nextPath));
                if ("batch".equals(action)) {
                  calls.add(previewFile("extra", "two.svg"));
                }
                return Flux.just(new ChatResponse(null, calls, null, null, "STOP"));
              }
              if (round == 3) {
                var publishArgs = Map.<String, Object>of("sandboxPath", nextPath);
                var publish =
                    ToolUseBlock.builder()
                        .id("publish-next")
                        .name("publish_workspace_output")
                        .input(publishArgs)
                        .content(JsonUtils.toJson(publishArgs))
                        .build();
                return Flux.just(new ChatResponse(null, List.of(publish), null, null, "STOP"));
              }
              return Flux.just(
                  new ChatResponse(
                      null, List.of(TextBlock.builder().text("已保存").build()), null, null, "STOP"));
            });
    Supplier<EngineRunResult> run =
        () ->
            engine.execute(
                input,
                textOnlySink(ignored -> {}),
                () -> true,
                CurrentEngineFixtures.completeDelivery());
    boolean forbidden = Set.of("batch", "overwrite").contains(action);
    if (forbidden) {
      assertThatThrownBy(run::get)
          .isInstanceOfSatisfying(
              IncompleteModelOutputException.class,
              error ->
                  assertThat(error.getReason())
                      .isEqualTo(IncompleteModelOutputException.Reason.RECOVERY_NO_PROGRESS));
    } else {
      assertThat(run.get()).isInstanceOf(EngineRunResult.Completed.class);
      assertThat(
              requests.getLast().stream()
                  .flatMap(msg -> msg.getContentBlocks(ToolResultBlock.class).stream())
                  .flatMap(result -> result.getOutput().stream())
                  .filter(TextBlock.class::isInstance)
                  .map(TextBlock.class::cast)
                  .map(TextBlock::getText))
          .anyMatch(text -> text.contains("preview-" + nextPath));
      assertThat(new String(savedFiles.get(nextPath), java.nio.charset.StandardCharsets.UTF_8))
          .contains("<svg", "<title>next</title>");
      verify(outputs)
          .publishExplicit(
              eq(lease), nullable(String.class), eq(nextPath), eq(savedFiles.get(nextPath)));
    }
    if (staged) {
      assertThat(new String(savedFiles.get("one.svg"), java.nio.charset.StandardCharsets.UTF_8))
          .contains("<title>saved</title>");
    }
    assertThat(requests).hasSize((staged ? 1 : 0) + (forbidden ? 2 : 4));
    verify(budgets, times(staged ? 1 : 0))
        .reserveTool(
            eq(lease), eq("write_file"), eq("saved"), anyString(), anyBoolean(), anyBoolean());
    verify(budgets, times(forbidden ? 0 : 1))
        .reserveTool(
            eq(lease), eq("write_file"), eq("next"), anyString(), anyBoolean(), anyBoolean());
    verify(budgets, never())
        .reserveTool(
            eq(lease), eq("write_file"), eq("discard"), anyString(), anyBoolean(), anyBoolean());
    verify(budgets, never())
        .reserveTool(
            eq(lease), eq("write_file"), eq("extra"), anyString(), anyBoolean(), anyBoolean());
    var recoveryInput = requests.get(staged ? 2 : 1);
    assertThat(
            recoveryInput.stream()
                .flatMap(msg -> msg.getContentBlocks(ToolUseBlock.class).stream())
                .map(ToolUseBlock::getId))
        .containsExactlyElementsOf(staged ? List.of("saved") : List.of());
    assertThat(recoveryInput.stream().map(Msg::getTextContent))
        .anyMatch(
            text ->
                text.contains(
                    (interruption.equals("tool")
                            ? AgentPrompt.TRUNCATED_TOOL_RECOVERY
                            : AgentPrompt.TRUNCATED_STEP_RECOVERY)
                        .text()));
  }

  private static ToolUseBlock previewFile(String id, String path) {
    var args =
        Map.<String, Object>of(
            "path",
            path,
            "content",
            "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 20'><title>"
                + id
                + "</title><circle cx='10' cy='10' r='6'/></svg>");
    return ToolUseBlock.builder()
        .id(id)
        .name("write_file")
        .input(args)
        .content(JsonUtils.toJson(args))
        .build();
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.CsvSource({
    "true,true,true,complete",
    "true,false,true,complete",
    "false,false,true,complete",
    "true,false,false,complete",
    "true,true,false,complete",
    "true,false,true,unknown",
    "true,false,true,approval",
    "true,false,true,budget",
    "true,false,true,time",
    "true,false,true,tokens",
    "false,true,false,complete",
    "false,false,false,missing",
    "false,false,false,output"
  })
  void replansOneTruncatedResponseOnlyFromConfirmedCheckpoint(
      boolean priorWork, boolean secondAttemptCompletes, boolean toolOutput, String recoveryGate) {
    when(search.search(anyString(), any())).thenReturn(List.of());
    var factory = mock(AgentModelFactory.class);
    var gemini = mock(io.agentscope.extensions.model.gemini.GeminiChatModel.class);
    when(factory.createBound(any(), any())).thenReturn(gemini);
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
              if (secondAttemptCompletes && requests.size() == (priorWork ? 3 : 2)) {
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
                      null,
                      toolOutput
                          ? List.of(truncated)
                          : List.of(TextBlock.builder().text("截断的回答").build()),
                      null,
                      null,
                      null),
                  new ChatResponse(null, List.of(), null, null, "MAX_TOKENS"));
            });
    var checkpoint = spy(new InMemoryAgentStateStore());
    if ("missing".equals(recoveryGate)) {
      doReturn(java.util.Optional.empty())
          .when(checkpoint)
          .get(
              anyString(),
              anyString(),
              eq("agent_state"),
              eq(io.agentscope.core.state.AgentState.class));
    }
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            mock(PersonalMemoryStore.class),
            currentCandidateTools(),
            currentArtifactTools(),
            checkpoint);
    var progress =
        switch (recoveryGate) {
          case "unknown" ->
              new DeliveryProgress(
                  DeliveryVerdict.BLOCKED, null, "external_outcome_unknown", false);
          case "approval" ->
              new DeliveryProgress(DeliveryVerdict.AWAITING_DECISION, null, null, false);
          default -> CurrentEngineFixtures.completeDelivery().apply(null);
        };
    if ("budget".equals(recoveryGate)) {
      when(budgets.remaining(any()))
          .thenAnswer(ignored -> new ExecutionBudgetRemaining(600000, requests.size() < 2 ? 2 : 0));
    }
    if ("time".equals(recoveryGate)) {
      when(budgets.remaining(any()))
          .thenAnswer(
              ignored -> new ExecutionBudgetRemaining(requests.size() < 2 ? 600000 : 29999, 2));
    }
    if ("tokens".equals(recoveryGate)) {
      when(budgets.canReserveOutputTokens(eq(lease), eq(16384))).thenReturn(false);
    }
    var input = runInput(currentSnapshot());
    var execution =
        "output".equals(recoveryGate)
            ? input.toBuilder()
                .deliveryRequirements(
                    List.of(
                        new com.donts.backend.agent.domain.task.model.OutputRequirement(
                            "requested", 1L, "report.html", "report.html", true)))
                .build()
            : input;
    Supplier<EngineRunResult> execute =
        () ->
            engine.execute(execution, textOnlySink(ignored -> {}), () -> true, answer -> progress);

    if ("unknown".equals(recoveryGate)) {
      assertThat(execute.get())
          .isInstanceOfSatisfying(
              EngineRunResult.Failed.class,
              blocked -> assertThat(blocked.blockerCode()).isEqualTo("external_outcome_unknown"));
    } else if ("approval".equals(recoveryGate)) {
      assertThat(execute.get()).isInstanceOf(EngineRunResult.PausedForDecision.class);
    } else if (secondAttemptCompletes) {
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
    int expectedRequests =
        priorWork
            ? ("complete".equals(recoveryGate) ? 3 : 2)
            : "missing".equals(recoveryGate) ? 1 : 2;
    assertThat(requests).hasSize(expectedRequests);
    if (!priorWork && secondAttemptCompletes) {
      List<Msg> replan = requests.getLast();
      assertThat(replan)
          .extracting(Msg::getTextContent)
          .noneMatch("截断的回答"::equals)
          .anyMatch(text -> text.contains("上一轮生成达到长度上限"));
      assertThat(
              replan.stream()
                  .filter(msg -> msg.getRole() == MsgRole.USER)
                  .map(Msg::getTextContent)
                  .filter(execution.goal()::equals))
          .hasSize(1);
      verify(streams).retryAnswer(lease);
    }
    verify(search, times(priorWork ? 1 : 0)).search(eq("owner"), any());
    var bindings =
        org.mockito.ArgumentCaptor.forClass(
            com.donts.backend.agent.application.model.dto.ModelRequestBinding.class);
    verify(factory, times(requests.size())).createBound(bindings.capture(), any());
    assertThat(bindings.getAllValues())
        .extracting(com.donts.backend.agent.application.model.dto.ModelRequestBinding::requestId)
        .doesNotHaveDuplicates();
    if (priorWork && toolOutput && "complete".equals(recoveryGate)) {
      List<Msg> recovery = requests.getLast();
      assertThat(recovery)
          .extracting(Msg::getTextContent)
          .anySatisfy(text -> assertThat(text).contains("先前的工具调用因输出长度限制被截断，尚未执行"));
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

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.CsvSource({
    "gemini,max,MAX_TOKENS",
    "gemini,eof,MISSING_TERMINAL",
    "gemini,io,TRANSPORT_INTERRUPTED",
    "gemini,socket_timeout,REQUEST_TIMEOUT",
    "gemini,filter,CONTENT_FILTERED",
    "gemini,late,PROVIDER_INCOMPLETE",
    "gemini,duplicate,PROVIDER_INCOMPLETE",
    "responses,max,MAX_TOKENS",
    "responses,eof,MISSING_TERMINAL",
    "responses,io,TRANSPORT_INTERRUPTED",
    "responses,request_timeout,REQUEST_TIMEOUT",
    "responses,filter,CONTENT_FILTERED",
    "responses,late,PROVIDER_INCOMPLETE",
    "responses,duplicate,PROVIDER_INCOMPLETE"
  })
  void unfinishedModelRoundCannotDispatchEitherParseableTool(
      String protocol, String ending, String expectedReason) {
    var factory = mock(AgentModelFactory.class);
    Model provider =
        "gemini".equals(protocol)
            ? mock(io.agentscope.extensions.model.gemini.GeminiChatModel.class)
            : mock(io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel.class);
    when(factory.createBound(any(), any())).thenReturn(provider);
    var first =
        ToolUseBlock.builder()
            .id("first")
            .name("search_knowledge")
            .content("{\"q\":\"first\"}")
            .build();
    var second =
        ToolUseBlock.builder()
            .id("second")
            .name("search_knowledge")
            .content("{\"q\":\"second\"}")
            .build();
    var fragments =
        Flux.just(
            new ChatResponse(null, List.of(first), null, null, null),
            new ChatResponse(null, List.of(second), null, null, null));
    String stop = "gemini".equals(protocol) ? "STOP" : "completed";
    var normal = new ChatResponse(null, List.of(), null, null, stop);
    var end =
        switch (ending) {
          case "late" ->
              Flux.just(normal, new ChatResponse(null, List.of(second), null, null, null));
          case "duplicate" -> Flux.just(normal, normal);
          case "eof" -> Flux.<ChatResponse>empty();
          case "socket_timeout" ->
              Flux.<ChatResponse>error(
                  new java.io.IOException("wrapper", new java.net.SocketTimeoutException()));
          case "request_timeout" ->
              Flux.<ChatResponse>error(new java.net.http.HttpTimeoutException("timed out"));
          case "io" -> Flux.<ChatResponse>error(new java.io.EOFException("socket closed"));
          case "max", "filter" -> {
            String geminiFinish = "max".equals(ending) ? "MAX_TOKENS" : "SAFETY";
            String responsesReason = "max".equals(ending) ? "max_output_tokens" : "content_filter";
            yield Flux.just(
                "gemini".equals(protocol)
                    ? new ChatResponse(null, List.of(), null, null, geminiFinish)
                    : new ChatResponse(
                        null,
                        List.of(),
                        null,
                        Map.of("openai.response.incomplete_reason", responsesReason),
                        "incomplete"));
          }
          default -> throw new AssertionError(ending);
        };
    when(provider.stream(anyList(), anyList(), any())).thenReturn(fragments.concatWith(end));
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            mock(PersonalMemoryStore.class),
            currentCandidateTools(),
            currentArtifactTools());
    var failure =
        org.junit.jupiter.api.Assertions.assertThrows(
            com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.class,
            () ->
                engine.execute(
                    runInput(currentSnapshot()),
                    textOnlySink(ignored -> {}),
                    () -> true,
                    CurrentEngineFixtures.completeDelivery()));
    assertThat(failure.getReason().name()).isEqualTo(expectedReason);
    verify(provider, times("max".equals(ending) ? 2 : 1)).stream(anyList(), anyList(), any());
    verifyNoInteractions(search);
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
    when(factory.createBound(any(), any()))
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
    when(factory.createBound(any(), any())).thenReturn(scripted);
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
    when(factory.createBound(any(), any()))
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
