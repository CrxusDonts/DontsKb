package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.checkpoint.*;
import com.donts.backend.agent.infrastructure.engine.completion.CompletionReviewer;
import com.donts.backend.agent.infrastructure.engine.contentedit.CandidateTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.EditTools;
import com.donts.backend.agent.infrastructure.engine.mcp.*;
import com.donts.backend.agent.infrastructure.engine.model.*;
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
import io.agentscope.core.tool.Toolkit;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class UnifiedHarnessTest {
  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.EnumSource(
      value = TaskKind.class,
      names = {"ANSWER", "RESEARCH", "EDIT", "COLLECT", "ACTION"})
  void historicalTaskKindsAreRejected(TaskKind kind) {
    var current = lease.toBuilder().kind(kind).build();
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any())).thenReturn(model((messages, tools) -> text()));
    var memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    var reviewer = mock(CompletionReviewer.class);
    when(reviewer.review(any(), eq(current), anyString(), any(), any()))
        .thenReturn(new RubricCheck(true, true, true, List.of()));
    doAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get())
        .when(tasks)
        .fenced(eq(current), any());
    var engine =
        new AgentScopeEngine(
            new AgentModelProperties(),
            memory,
            knowledge,
            mcp,
            action,
            edit,
            candidateTools,
            ArtifactFixtures.tools(),
            capture,
            tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            reviewer,
            new InMemoryAgentStateStore(),
            tasks,
            Schedulers.immediate(),
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            currentCapabilities(),
            currentCandidateTools(),
            currentArtifactTools());
    assertThatThrownBy(() -> engine.execute(current, ignored -> {}, () -> true))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("Invalid task execution snapshot");
    verifyNoInteractions(factory);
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
        com.donts.backend.agent.application.task.dto.CapabilitySnapshot.builder()
            .toolContractVersion(2)
            .schemaVersion(1)
            .taskId("task")
            .admissionGoalRevision(1)
            .kind(TaskKind.AGENT)
            .toolNames(frozen)
            .askToolNames(Set.of("apply_document_candidate", "create_capture_note"))
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(false)
            .executionInputs(
                com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
            .build();
    var store = mock(com.donts.backend.agent.application.capability.port.CapabilityStore.class);
    when(store.find("owner", "task")).thenReturn(Optional.of(snapshot));
    var sandbox =
        mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class);
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any()))
        .thenReturn(
            model(
                (messages, tools) -> {
                  assertThat(tools)
                      .extracting(ToolSchema::getName)
                      .containsExactlyInAnyOrderElementsOf(frozen);
                  assertThat(messages.getFirst().getTextContent()).doesNotContain("只有远端工作区");
                  return text();
                }));
    var memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(
            new ConversationSnapshot(
                null, List.of(TaskView.builder().id("task").materials(List.of()).build()), 0));
    doAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get())
        .when(tasks)
        .fenced(eq(lease), any());
    var engine =
        new AgentScopeEngine(
            new AgentModelProperties(),
            memory,
            knowledge,
            mcp,
            action,
            edit,
            candidateTools,
            ArtifactFixtures.tools(),
            capture,
            tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            mock(CompletionReviewer.class),
            new InMemoryAgentStateStore(),
            tasks,
            Schedulers.immediate(),
            factory,
            sandbox,
            store,
            currentCandidateTools(),
            currentArtifactTools());
    configureEngine(engine);
    assertThat(engine.execute(lease, ignored -> {}, () -> true).answer()).isEqualTo("统一回答");
    verifyNoInteractions(sandbox);
    Toolkit newlyAvailable = new Toolkit();
    newlyAvailable.registerTool(
        new io.agentscope.core.tool.SchemaOnlyTool(
            "tavily_search", "newly available", Map.of("type", "object")));
    when(tavily.toolkit(any(), any())).thenReturn(newlyAvailable);
    assertThat(engine.execute(lease, ignored -> {}, () -> true).answer()).isEqualTo("统一回答");
    when(store.find("owner", "task")).thenReturn(Optional.empty());
    assertThatThrownBy(() -> engine.execute(lease, ignored -> {}, () -> true))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("Missing task capability");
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
    var middleware =
        new TaskExecutionMiddleware(
            tasks, lease, () -> true, Schedulers.immediate(), mock(PersonalMemoryStore.class));
    Set<String> expected = Set.copyOf(restricted.getToolNames());
    try (var harness =
        HarnessFactory.agent(
            model((messages, tools) -> text()),
            new InMemoryAgentStateStore(),
            restricted,
            middleware,
            expected,
            Set.of("apply_document_candidate", "create_capture_note"))) {
      assertThat(harness.getToolkit().getToolNames())
          .contains("search_knowledge")
          .doesNotContain("query_connection", "prepare_document_artifact");
    }
  }

  static final Set<String> EXPECTED =
      Set.of(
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
  final ApprovalService approvals = mock(ApprovalService.class);
  final KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
  final McpConnectionStore connections = mock(McpConnectionStore.class);
  final McpGateway gateway = mock(McpGateway.class);
  final KnowledgeSearchApi search = mock(KnowledgeSearchApi.class);
  final TavilyTools tavily = mock(TavilyTools.class);
  final KnowledgeTools knowledge = new KnowledgeTools(search, materials, Schedulers.immediate());
  final EditTools edit = new EditTools(mock(KnowledgeApi.class), approvals, Schedulers.immediate());
  final DocumentCandidates documentCandidates = mock(DocumentCandidates.class);
  final CandidateTools candidateTools =
      new CandidateTools(
          documentCandidates, mock(KnowledgeApi.class), tasks, Schedulers.immediate());
  final CaptureTools capture =
      new CaptureTools(mock(CaptureAgentApi.class), materials, approvals, Schedulers.immediate());
  final McpTools mcp = new McpTools(connections, gateway, tasks, materials, Schedulers.immediate());
  final McpActionTools action =
      new McpActionTools(connections, gateway, tasks, approvals, Schedulers.immediate());
  final ExecutionLease lease =
      ExecutionLease.builder()
          .runId("run")
          .taskId("task")
          .conversationId("conversation")
          .ownerId("owner")
          .sessionDigest("digest")
          .fencing(1)
          .goal("统一目标")
          .goalRevision(1)
          .modelId("m")
          .modelVersion("v")
          .history(HistoryWindow.freeze(List.of()))
          .kind(TaskKind.AGENT)
          .previousOutput("")
          .policy(
              com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                  .ownerId("owner")
                  .taskId("task")
                  .budgetEpoch(1)
                  .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                  .modelId("m")
                  .modelVersion("v")
                  .initialOptions(
                      com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                          .defaults())
                  .build())
          .build();

  {
    when(tasks.remaining(any()))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(600000, 128));
    when(tavily.toolkit(any(), any())).thenAnswer(ignored -> new Toolkit());
    when(documentCandidates.settlement(any()))
        .thenReturn(
            new com.donts.backend.agent.application.content.dto.CandidateSettlement("clear", null));
  }

  private Set<String> currentNames() {
    Set<String> names = new HashSet<>(EXPECTED);
    names.addAll(
        Set.of(
            "revise_document_candidate",
            "discard_document_candidate",
            "revise_document_artifact",
            "discard_document_artifact",
            "read_execution_result"));
    return names;
  }

  private com.donts.backend.agent.application.capability.port.CapabilityStore
      currentCapabilities() {
    var store = mock(com.donts.backend.agent.application.capability.port.CapabilityStore.class);
    var snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(1)
            .toolContractVersion(2)
            .taskId("task")
            .admissionGoalRevision(1)
            .kind(TaskKind.AGENT)
            .toolNames(currentNames())
            .askToolNames(WRITES)
            .artifactKinds(
                Set.copyOf(
                    com.donts.backend.agent.application.content.artifact.dto.ArtifactKind.CODES))
            .mcpScopes(
                List.of(
                    new com.donts.backend.agent.application.mcp.dto.McpScope(
                        "c", "c", "t", "hash", "g")))
            .skills(List.of())
            .sandboxEnabled(false)
            .executionInputs(
                com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
            .build();
    when(store.find("owner", "task")).thenReturn(Optional.of(snapshot));
    return store;
  }

  private com.donts.backend.agent.infrastructure.engine.contentedit.CandidateToolsV2
      currentCandidateTools() {
    return new com.donts.backend.agent.infrastructure.engine.contentedit.CandidateToolsV2(
        candidateTools,
        documentCandidates,
        mock(com.donts.backend.agent.application.content.ModelReferences.class),
        tasks,
        Schedulers.immediate(),
        mock(com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
        mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
        ModelToolCallFixtures.memory());
  }

  private com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactToolsV2
      currentArtifactTools() {
    var artifacts = ArtifactFixtures.tools();
    return new com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactToolsV2(
        artifacts,
        mock(com.donts.backend.agent.application.content.ModelReferences.class),
        mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class),
        Schedulers.immediate(),
        mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
        ModelToolCallFixtures.memory());
  }

  private void configureEngine(AgentScopeEngine engine) {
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
    engine.setModelSelections(selections);
    engine.setModelGate(new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    engine.setResultReadTool(
        new com.donts.backend.agent.infrastructure.engine.context.ResultReadTool(
            mock(com.donts.backend.agent.application.material.ExecutionResults.class),
            Schedulers.immediate()));
  }

  Toolkit toolkit() {
    Toolkit kit = knowledge.toolkit(lease);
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
            mcp.toolkitV2(lease),
            action.toolkitV2(lease),
            new com.donts.backend.agent.infrastructure.engine.context.ResultReadTool(
                    mock(com.donts.backend.agent.application.material.ExecutionResults.class),
                    Schedulers.immediate())
                .toolkit(lease))) {
      source.getToolNames().forEach(name -> kit.registerAgentTool(source.getTool(name)));
    }
    return kit;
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
  void fixedCatalogReservesEveryAllowedToolAndRejectsHostAndLegacyPlanTools() {
    var middleware =
        new TaskExecutionMiddleware(
            tasks,
            lease,
            () -> true,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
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
      verify(tasks)
          .reserveTool(eq(lease), eq(name), anyString(), anyString(), anyBoolean(), anyBoolean());
    }
    assertThat(calls).hasValue(allowed.size());
    clearInvocations(tasks);
    for (String name : List.of("plan_enter", "plan_write", "shell", "unknown_tool")) {
      var input = new ActingInput(List.of(call(name)));
      assertThatThrownBy(
              () -> middleware.onActing(null, null, input, next -> Flux.empty()).blockLast())
          .isInstanceOf(IllegalStateException.class)
          .hasMessage("Tool ACL denied");
    }
    verifyNoInteractions(tasks);
  }

  @Test
  void lostLeaseCancelsBeforeReservingOrExecutingAnyTool() {
    var middleware =
        new TaskExecutionMiddleware(
            tasks, lease, () -> false, Schedulers.immediate(), mock(PersonalMemoryStore.class));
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
    verifyNoInteractions(tasks);
  }

  @Test
  void harnessExposesExactCatalogAndVerbatimSystemPromptWithoutConnectionGrants() {
    var model =
        model(
            (messages, tools) -> {
              assertThat(messages.getFirst().getTextContent())
                  .isEqualTo(
                      com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt
                          .PERSONAL_AGENT_V2
                          .text());
              assertThat(tools)
                  .extracting(ToolSchema::getName)
                  .containsExactlyInAnyOrderElementsOf(currentNames());
              return text();
            });
    var middleware =
        new TaskExecutionMiddleware(
            tasks,
            lease,
            () -> true,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
    try (var harness =
        HarnessFactory.agent(
            model, new InMemoryAgentStateStore(), toolkit(), middleware, currentNames(), WRITES)) {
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
                    model,
                    new InMemoryAgentStateStore(),
                    missing,
                    middleware,
                    currentNames(),
                    WRITES))
        .isInstanceOf(IllegalStateException.class);
    Toolkit extra = toolkit();
    extra.registerTool(
        new io.agentscope.core.tool.SchemaOnlyTool("shell", "denied", Map.of("type", "object")));
    assertThatThrownBy(
            () ->
                HarnessFactory.agent(
                    model,
                    new InMemoryAgentStateStore(),
                    extra,
                    middleware,
                    currentNames(),
                    WRITES))
        .isInstanceOf(IllegalStateException.class);
  }

  @Test
  void allWritesSuspendForProductApprovalBeforeAnyToolExecutes() {
    for (String name : WRITES) {
      Model model =
          model(
              (messages, tools) ->
                  ChatResponse.builder()
                      .content(List.of(call(name)))
                      .finishReason("tool_calls")
                      .build());
      var middleware =
          new TaskExecutionMiddleware(
              tasks,
              lease,
              () -> true,
              Schedulers.immediate(),
              org.mockito.Mockito.mock(
                  com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
      try (var harness =
          HarnessFactory.agent(
              model,
              new InMemoryAgentStateStore(),
              toolkit(),
              middleware,
              currentNames(),
              WRITES)) {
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
    var middleware =
        new TaskExecutionMiddleware(
            tasks,
            lease,
            () -> true,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
    try (var harness =
        HarnessFactory.agent(
            model, new InMemoryAgentStateStore(), toolkit(), middleware, currentNames(), WRITES)) {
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
  void stoppedCandidateReturnsIncompleteOutcomeWithTheFinalExplanation() {
    var properties = new AgentModelProperties();
    var current = lease.toBuilder().modelVersion("fixture-version").build();
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(
            new ConversationSnapshot(
                null, List.of(TaskView.builder().id("task").materials(List.of()).build()), 0));
    when(tasks.fenced(eq(current), any()))
        .thenAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get());
    var docs = mock(DocumentCandidates.class);
    when(docs.settlement(current))
        .thenReturn(
            new com.donts.backend.agent.application.content.dto.CandidateSettlement(
                "incomplete", "候选已停止"));
    var candidate =
        new CandidateTools(docs, mock(KnowledgeApi.class), tasks, Schedulers.immediate());
    var artifact = ArtifactFixtures.tools();
    when(artifact.settlement(current))
        .thenReturn(
            new com.donts.backend.agent.application.content.dto.CandidateSettlement("clear", null));
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any())).thenReturn(model((messages, tools) -> text()));
    var memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    var engine =
        new AgentScopeEngine(
            properties,
            memory,
            knowledge,
            mcp,
            action,
            edit,
            candidate,
            artifact,
            capture,
            tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            mock(CompletionReviewer.class),
            new InMemoryAgentStateStore(),
            tasks,
            Schedulers.immediate(),
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            currentCapabilities(),
            currentCandidateTools(),
            currentArtifactTools());
    configureEngine(engine);
    AgentExecutionOutcome outcome = engine.execute(current, ignored -> {}, () -> true);
    assertThat(outcome.goalSatisfied()).isFalse();
    assertThat(outcome.answer()).isEqualTo("统一回答");
    assertThat(outcome.blocker()).isEqualTo("document_candidate_pending");
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(booleans = {false, true})
  void readyCandidateGetsAtMostOneSystemCorrectionBeforeIncompleteOutcome(boolean artifactPending) {
    var properties = new AgentModelProperties();
    var current = lease.toBuilder().modelVersion("fixture-version").build();
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(
            new ConversationSnapshot(
                null, List.of(TaskView.builder().id("task").materials(List.of()).build()), 0));
    when(tasks.fenced(eq(current), any()))
        .thenAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get());
    var docs = mock(DocumentCandidates.class);
    var pending =
        new com.donts.backend.agent.application.content.dto.CandidateSettlement(
            "needs_approval", "仍需批准");
    if (!artifactPending) {
      when(docs.settlement(current)).thenReturn(pending);
    } else {
      when(docs.settlement(current))
          .thenReturn(
              new com.donts.backend.agent.application.content.dto.CandidateSettlement(
                  "clear", null));
    }
    var candidate =
        new CandidateTools(docs, mock(KnowledgeApi.class), tasks, Schedulers.immediate());
    var artifact = ArtifactFixtures.tools();
    if (artifactPending) {
      when(artifact.settlement(current)).thenReturn(pending);
    }
    var requests = new AtomicInteger();
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any()))
        .thenReturn(
            model(
                (messages, tools) -> {
                  if (requests.incrementAndGet() == 2) {
                    assertThat(
                            messages.stream()
                                .filter(message -> message.getRole() == MsgRole.SYSTEM)
                                .map(Msg::getTextContent))
                        .anyMatch(
                            value ->
                                value.contains("候选或作品尚未完成")
                                    && value.contains("逐个")
                                    && value.contains("明确放弃"));
                  }
                  return text();
                }));
    var memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    var engine =
        new AgentScopeEngine(
            properties,
            memory,
            knowledge,
            mcp,
            action,
            edit,
            candidate,
            artifact,
            capture,
            tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            mock(CompletionReviewer.class),
            new InMemoryAgentStateStore(),
            tasks,
            Schedulers.immediate(),
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            currentCapabilities(),
            currentCandidateTools(),
            currentArtifactTools());
    configureEngine(engine);
    AgentExecutionOutcome outcome = engine.execute(current, ignored -> {}, () -> true);
    assertThat(requests).hasValue(2);
    verify(tasks, times(1)).retryAnswer(current);
    assertThat(outcome.goalSatisfied()).isFalse();
    assertThat(outcome.answer()).isEqualTo("统一回答");
  }

  @Test
  void directModelAnswerUsesOneRequestAndNeverCallsCompletionReviewer() {
    var properties = new AgentModelProperties();
    var current = lease.toBuilder().modelVersion("fixture-version").build();
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(
            new ConversationSnapshot(
                null, List.of(TaskView.builder().id("task").materials(List.of()).build()), 0));
    doAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get())
        .when(tasks)
        .fenced(eq(current), any());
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
    var reviewer = mock(CompletionReviewer.class);
    var memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    var engine =
        new AgentScopeEngine(
            properties,
            memory,
            knowledge,
            mcp,
            action,
            edit,
            candidateTools,
            ArtifactFixtures.tools(),
            capture,
            tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            reviewer,
            new InMemoryAgentStateStore(),
            tasks,
            Schedulers.immediate(),
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            currentCapabilities(),
            currentCandidateTools(),
            currentArtifactTools());
    configureEngine(engine);
    assertThat(engine.execute(current, ignored -> {}, () -> true).answer()).isEqualTo("统一回答");
    assertThat(count).hasValue(1);
    verifyNoInteractions(reviewer);
    verify(tasks, never()).rubric(any(), any());
    assertThat(
            mockingDetails(tasks).getInvocations().stream()
                .filter(invocation -> invocation.getMethod().getName().equals("progress"))
                .map(invocation -> invocation.getArgument(1, String.class)))
        .contains("model");
  }

  @Test
  void nativeToolPreparationIsVisibleBeforeTheActingBudgetIsReserved() {
    var properties = new AgentModelProperties();
    var current = lease.toBuilder().modelVersion("fixture-version").build();
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(
            new ConversationSnapshot(
                null, List.of(TaskView.builder().id("task").materials(List.of()).build()), 0));
    doAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get())
        .when(tasks)
        .fenced(eq(current), any());
    when(search.search(anyString(), any())).thenReturn(List.of());
    doAnswer(
            invocation -> {
              assertThat(
                      mockingDetails(tasks).getInvocations().stream()
                          .filter(call -> call.getMethod().getName().equals("progress"))
                          .map(call -> call.getArgument(1, String.class)))
                  .contains("preparing:search_knowledge");
              return null;
            })
        .when(tasks)
        .reserveTool(
            eq(current),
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
    when(memory.context("owner")).thenReturn("");
    var engine =
        new AgentScopeEngine(
            properties,
            memory,
            knowledge,
            mcp,
            action,
            edit,
            candidateTools,
            ArtifactFixtures.tools(),
            capture,
            tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            mock(CompletionReviewer.class),
            new InMemoryAgentStateStore(),
            tasks,
            Schedulers.immediate(),
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            currentCapabilities(),
            currentCandidateTools(),
            currentArtifactTools());
    configureEngine(engine);
    assertThat(engine.execute(current, ignored -> {}, () -> true).answer()).isEqualTo("统一回答");
    verify(tasks)
        .reserveTool(
            eq(current),
            eq("search_knowledge"),
            anyString(),
            anyString(),
            anyBoolean(),
            anyBoolean());
  }

  @Test
  void thinkingDeltasPrecedeAnswerAndNeverReachAnswerCallback() {
    var properties = new AgentModelProperties();
    var current = lease.toBuilder().modelVersion("fixture-version").build();
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(
            new ConversationSnapshot(
                null, List.of(TaskView.builder().id("task").materials(List.of()).build()), 0));
    doAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get())
        .when(tasks)
        .fenced(eq(current), any());
    var observed = new ArrayList<String>();
    doAnswer(
            invocation -> {
              observed.add("thinking_delta:" + invocation.getArgument(1));
              return null;
            })
        .when(tasks)
        .thinking(eq(current), anyString());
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
    when(memory.context("owner")).thenReturn("");
    var engine =
        new AgentScopeEngine(
            properties,
            memory,
            knowledge,
            mcp,
            action,
            edit,
            candidateTools,
            ArtifactFixtures.tools(),
            capture,
            tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            mock(CompletionReviewer.class),
            new InMemoryAgentStateStore(),
            tasks,
            Schedulers.immediate(),
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            currentCapabilities(),
            currentCandidateTools(),
            currentArtifactTools());
    configureEngine(engine);
    var answerDeltas = new StringBuilder();
    String answer =
        engine
            .execute(
                current,
                text -> {
                  observed.add("message_delta:" + text);
                  answerDeltas.append(text);
                },
                () -> true)
            .answer();
    assertThat(observed)
        .containsExactly("thinking_delta:先思考", "thinking_delta:再检查", "message_delta:统一回答");
    assertThat(answer).isEqualTo("统一回答");
    assertThat(answerDeltas.toString()).isEqualTo("统一回答");
  }

  @Test
  void nativeSdkLoopSendsThinkingAndTextThroughTheOrderedStreamSink() {
    var properties = new AgentModelProperties();
    var current = lease.toBuilder().modelVersion("fixture-version").build();
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(
            new ConversationSnapshot(
                null, List.of(TaskView.builder().id("task").materials(List.of()).build()), 0));
    doAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get())
        .when(tasks)
        .fenced(eq(current), any());
    var observed = new ArrayList<String>();
    doAnswer(
            invocation -> {
              observed.add("thinking_delta:" + invocation.getArgument(1));
              return null;
            })
        .when(tasks)
        .thinking(eq(current), anyString());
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
    when(memory.context("owner")).thenReturn("");
    var engine =
        new AgentScopeEngine(
            properties,
            memory,
            knowledge,
            mcp,
            action,
            edit,
            candidateTools,
            ArtifactFixtures.tools(),
            capture,
            tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            mock(CompletionReviewer.class),
            new InMemoryAgentStateStore(),
            tasks,
            Schedulers.immediate(),
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            currentCapabilities(),
            currentCandidateTools(),
            currentArtifactTools());
    configureEngine(engine);
    var answerDeltas = new StringBuilder();
    String answer =
        engine
            .execute(
                current,
                new com.donts.backend.agent.application.task.port.StreamSink() {
                  public void accept(String text) {
                    observed.add("message_delta:" + text);
                    answerDeltas.append(text);
                  }

                  public void thinking(String text) {
                    observed.add("thinking_delta:" + text);
                  }

                  public void boundary() {
                    observed.add("boundary");
                  }
                },
                () -> true)
            .answer();
    assertThat(observed).contains("boundary");
    assertThat(observed.stream().filter(value -> !value.equals("boundary")).toList())
        .containsExactly("thinking_delta:先思考", "thinking_delta:再检查", "message_delta:统一回答");
    verify(tasks, never()).thinking(eq(current), anyString());
    assertThat(answer).isEqualTo("统一回答");
    assertThat(answerDeltas.toString()).isEqualTo("统一回答");
  }

  @Test
  void changedGoalUsesSeparateCheckpointForUnifiedWriteApproval() {
    assertThat(FencedAgentStateStore.checkpointId(lease.toBuilder().goalRevision(2).build()))
        .isEqualTo("task:goal:2");
  }

  @Test
  void nativeReasoningSummaryBecomesAThinkingEvent() {
    var properties = new AgentModelProperties();
    var current = lease.toBuilder().modelVersion("fixture-version").build();
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(
            new ConversationSnapshot(
                null, List.of(TaskView.builder().id("task").materials(List.of()).build()), 0));
    doAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get())
        .when(tasks)
        .fenced(eq(current), any());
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
    var reviewer = mock(CompletionReviewer.class);
    var memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    var engine =
        new AgentScopeEngine(
            properties,
            memory,
            knowledge,
            mcp,
            action,
            edit,
            candidateTools,
            ArtifactFixtures.tools(),
            capture,
            tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            reviewer,
            new InMemoryAgentStateStore(),
            tasks,
            Schedulers.immediate(),
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            currentCapabilities(),
            currentCandidateTools(),
            currentArtifactTools());
    configureEngine(engine);
    assertThat(engine.execute(current, ignored -> {}, () -> true).answer()).isEqualTo("统一回答");
    verify(tasks).thinking(current, "先看材料");
  }
}
