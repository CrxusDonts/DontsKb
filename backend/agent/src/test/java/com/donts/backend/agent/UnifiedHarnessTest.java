package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.content.DocumentAuthoringService;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.ArtifactRenderer;
import com.donts.backend.agent.application.content.artifact.port.ArtifactSources;
import com.donts.backend.agent.application.content.dto.DocumentWriteResult;
import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.SearchHandleIndex;
import com.donts.backend.agent.application.execution.LoopProgressGuard;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.execution.dto.DeliveryProgress;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.approval.UserInputTools;
import com.donts.backend.agent.infrastructure.engine.checkpoint.*;
import com.donts.backend.agent.infrastructure.engine.contentedit.DiagramRenderTool;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentAuthoringTools;
import com.donts.backend.agent.infrastructure.engine.mcp.*;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedReadRefTool;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedSearchTool;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.knowledge.api.*;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.*;
import io.agentscope.core.message.*;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.model.*;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

class UnifiedHarnessTest {
  static final Set<String> EXPECTED =
      Set.of(
          AgentToolNames.TOOL_SEARCH,
          AgentToolNames.SEARCH,
          AgentToolNames.READ_REF,
          AgentToolNames.READ_DOC,
          AgentToolNames.WRITE_DOC,
          AgentToolNames.EDIT_DOC,
          AgentToolNames.RENDER_DIAGRAM,
          AgentToolNames.CAPTURE,
          AgentToolNames.MANAGE_DOC,
          AgentToolNames.MANAGE_BLOG,
          AgentToolNames.WORKSPACE,
          AgentToolNames.MCP_CALL);
  static final Set<String> WRITES = AgentToolNames.WRITES;
  final TaskStore tasks = mock(TaskStore.class);
  final TaskFence fence = mock(TaskFence.class);
  final TaskBudgetStore budgets = mock(TaskBudgetStore.class);
  final TaskStreamStore streams = mock(TaskStreamStore.class);
  final ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
  final TaskMaterialStore materialStore = mock(TaskMaterialStore.class);
  final ExecutionIdentity identity = mock(ExecutionIdentity.class);
  final ApprovalService approvals = mock(ApprovalService.class);
  final KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
  final KnowledgeApi knowledgeApi = mock(KnowledgeApi.class);
  final OpenReference openReference = mock(OpenReference.class);
  final McpConnectionStore connections = mock(McpConnectionStore.class);
  final McpGateway gateway = mock(McpGateway.class);
  final KnowledgeSearchApi search = mock(KnowledgeSearchApi.class);
  final TavilyTools tavily = mock(TavilyTools.class);
  final DocumentAuthoringService authoringService = mock(DocumentAuthoringService.class);
  final DocumentAuthoringTools authoringTools =
      new DocumentAuthoringTools(
          authoringService, knowledgeApi, fence, null, Schedulers.immediate());
  final DiagramRenderTool diagramRenderTool =
      new DiagramRenderTool(
          mock(ArtifactSources.class),
          mock(ArtifactRenderer.class),
          null,
          fence,
          Schedulers.immediate());
  final ToolSearch toolSearch =
      new ToolSearch(
          new com.donts.backend.agent.infrastructure.engine.mcp.McpToolDirectory(
              connections, fence),
          (o, q, d) -> Map.of(),
          Schedulers.immediate());
  final McpCallToolHandler mcpCall =
      new McpCallToolHandler(
          connections,
          gateway,
          fence,
          materialStore,
          materials,
          approvals,
          org.mockito.Mockito.mock(com.donts.backend.agent.application.mcp.McpBusinessAccess.class),
          org.mockito.Mockito.mock(com.donts.backend.agent.application.mcp.McpAccessRequests.class),
          Schedulers.immediate());

  @SuppressWarnings("unchecked")
  final UnifiedSearchTool unifiedSearch =
      new UnifiedSearchTool(
          search, mock(ObjectProvider.class), openReference, mock(SearchHandleIndex.class));

  final UnifiedReadRefTool unifiedReadRef =
      new UnifiedReadRefTool(
          openReference, materials, materialStore, mock(ConversationStore.class));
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
    when(identity.isActive(any())).thenReturn(true);
    doAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get())
        .when(fence)
        .fenced(any(), any());
  }

  private Set<String> currentNames() {
    Set<String> names = new HashSet<>(EXPECTED);
    names.add("ask_user");
    return names;
  }

  @SuppressWarnings("unchecked")
  static List<com.donts.backend.agent.application.execution.tool.ToolHandler<?, ?>>
      systemToolHandlers(ApprovalService approvals) {
    return List.of(
        new com.donts.backend.agent.application.systemtools.CaptureToolHandler(
            mock(com.donts.backend.capture.api.CaptureManageApi.class), approvals),
        new com.donts.backend.agent.application.systemtools.ManageDocToolHandler(
            mock(com.donts.backend.knowledge.api.KnowledgeManageApi.class),
            mock(KnowledgeApi.class),
            approvals),
        new com.donts.backend.agent.application.systemtools.ManageBlogToolHandler(
            mock(com.donts.backend.blog.api.BlogManageApi.class), approvals),
        new com.donts.backend.agent.application.systemtools.WorkspaceToolHandler(
            mock(ObjectProvider.class),
            mock(com.donts.backend.knowledge.api.KnowledgeManageApi.class),
            mock(com.donts.backend.identity.api.AccountPreferencesApi.class),
            mock(com.donts.backend.agent.application.skill.AgentSkills.class),
            mock(com.donts.backend.agent.application.conversation.port.ConversationStore.class),
            mock(com.donts.backend.agent.application.schedule.port.ScheduleStore.class),
            mock(OpenReference.class),
            approvals));
  }

  CapabilitySnapshot currentSnapshot() {
    Set<String> names = currentNames();
    return CapabilitySnapshot.builder()
        .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
        .taskId("task")
        .admissionGoalRevision(1)
        .toolNames(names)
        .askToolNames(AgentToolNames.approvalsFor(names))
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

  private AgentScopeEngine engine(
      AgentModelFactory factory,
      com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution sandbox,
      PersonalMemoryStore memory) {
    return engine(factory, sandbox, memory, new InMemoryAgentStateStore());
  }

  @SuppressWarnings("unchecked")
  private AgentScopeEngine engine(
      AgentModelFactory factory,
      com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution sandbox,
      PersonalMemoryStore memory,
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
    var approvalStore = mock(ApprovalStore.class);
    var handlers =
        new ArrayList<com.donts.backend.agent.application.execution.tool.ToolHandler<?, ?>>();
    handlers.add(unifiedSearch);
    handlers.add(unifiedReadRef);
    handlers.addAll(systemToolHandlers(approvals));
    var dispatcher =
        new ToolDispatcher(
            handlers,
            budgets,
            history,
            approvalStore,
            new LoopProgressGuard(),
            identity,
            java.time.Clock.systemUTC());
    var bridge = new AgentScopeToolBridge(dispatcher, Schedulers.immediate());
    ObjectProvider<ApprovalStore> approvalProvider = mock(ObjectProvider.class);
    when(approvalProvider.getIfAvailable()).thenReturn(approvalStore);
    return new AgentScopeEngine(
        memory,
        toolSearch,
        mcpCall,
        authoringTools,
        diagramRenderTool,
        tavily,
        new ApprovalResumption(approvalStore),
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
        new UserInputTools(
            mock(ApprovalService.class), mock(ApprovalStore.class), Schedulers.immediate()),
        dispatcher,
        bridge,
        mock(com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages.class),
        null,
        approvalProvider,
        null,
        AgentTracer.noop());
  }

  private static ToolBase stubTool(String name, String description) {
    ToolBase.Builder def =
        ToolBase.builder()
            .name(name)
            .description(description)
            .inputSchema(Map.of("type", "object", "properties", Map.of()));
    return new ToolBase(def) {
      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
        return Mono.just(ToolResultBlock.text("{}"));
      }
    };
  }

  Toolkit toolkit() {
    return toolkit(currentSnapshot());
  }

  Toolkit toolkit(CapabilitySnapshot snapshot) {
    Toolkit kit = new Toolkit();
    var handlers =
        new ArrayList<com.donts.backend.agent.application.execution.tool.ToolHandler<?, ?>>();
    handlers.add(unifiedSearch);
    handlers.add(unifiedReadRef);
    handlers.addAll(systemToolHandlers(approvals));
    var dispatcher =
        new ToolDispatcher(
            handlers,
            budgets,
            history,
            mock(ApprovalStore.class),
            new LoopProgressGuard(),
            identity,
            java.time.Clock.systemUTC());
    new AgentScopeToolBridge(dispatcher, Schedulers.immediate())
        .attach(
            kit,
            lease,
            currentSnapshot(),
            () -> true,
            null,
            new java.util.concurrent.atomic.AtomicReference<>(),
            new java.util.concurrent.atomic.AtomicReference<>());
    for (Toolkit source :
        List.of(
            authoringTools.toolkit(lease, () -> true, ApprovalMode.DEFAULT, null, null),
            diagramRenderTool.toolkit(lease, () -> true, null, () -> true),
            toolSearch.toolkit(lease, snapshot.toolNames(), false),
            mcpCall.toolkit(lease, ApprovalMode.DEFAULT, null),
            new UserInputTools(
                    mock(ApprovalService.class), mock(ApprovalStore.class), Schedulers.immediate())
                .toolkit(lease))) {
      source.getToolNames().forEach(name -> kit.registerAgentTool(source.getTool(name)));
    }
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
  void executionReadsAllActivePersonalMemoriesWithoutScopeKeywordFiltering() {
    var factory = mock(AgentModelFactory.class);
    var memory = mock(PersonalMemoryStore.class);
    when(memory.recall(lease)).thenReturn("承接任务偏好样本");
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
                    "previous", "请起草团队周报", "一份周报")));
    var input = runInput(currentSnapshot()).toBuilder().history(history).goal("接着写。").build();
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            memory);

    assertThat(
            engine.execute(
                input,
                textOnlySink(ignored -> {}),
                () -> true,
                CurrentEngineFixtures.completeDelivery()))
        .isInstanceOf(EngineRunResult.Completed.class);
    verify(memory).recall(lease);
  }

  @Test
  void engineReadsFrozenCatalogAndNeverStartsUnadmittedSandbox() {
    Set<String> frozen = new HashSet<>(EXPECTED);
    frozen.removeAll(Set.of(AgentToolNames.MCP_CALL, AgentToolNames.RENDER_DIAGRAM));
    var snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task")
            .admissionGoalRevision(1)
            .toolNames(frozen)
            .askToolNames(AgentToolNames.approvalsFor(frozen))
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
                      .isSorted()
                      .containsExactlyInAnyOrderElementsOf(
                          CurrentEngineFixtures.initialTools(frozen))
                      .doesNotContain("delegate_tasks");
                  assertThat(messages.getFirst().getTextContent()).doesNotContain("只有远端工作区");
                  return text();
                }));
    var memory = mock(PersonalMemoryStore.class);
    var engine = engine(factory, sandbox, memory);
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
    newlyAvailable.registerTool(stubTool(AgentToolNames.WEB_SEARCH, "newly available"));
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
    for (String name : List.of(AgentToolNames.MCP_CALL, AgentToolNames.RENDER_DIAGRAM)) {
      restricted.removeTool(name);
    }
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task")
            .admissionGoalRevision(1)
            .toolNames(Set.copyOf(restricted.getToolNames()))
            .askToolNames(AgentToolNames.approvalsFor(Set.copyOf(restricted.getToolNames())))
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
          .contains(AgentToolNames.SEARCH)
          .doesNotContain(AgentToolNames.MCP_CALL, AgentToolNames.RENDER_DIAGRAM);
    }
  }

  @Test
  void fixedCatalogReservesEveryAllowedToolAndRejectsHostAndLegacyPlanTools() {
    CapabilitySnapshot snapshot = currentSnapshot();
    var middleware = middleware(snapshot);
    var calls = new AtomicInteger();
    Set<String> allowed = new HashSet<>(currentNames());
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
    var input = new ActingInput(List.of(call(AgentToolNames.SEARCH)));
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
              assertThat(messages.getFirst().getTextContent()).contains(AgentPrompt.CORE.text());
              assertThat(tools)
                  .extracting(ToolSchema::getName)
                  .isSorted()
                  .containsExactlyInAnyOrderElementsOf(
                      CurrentEngineFixtures.initialTools(currentNames()));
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
    missing.removeTool(AgentToolNames.READ_REF);
    assertThatThrownBy(
            () ->
                HarnessFactory.agent(
                    model, new InMemoryAgentStateStore(), missing, middleware, snapshot))
        .isInstanceOf(IllegalStateException.class);
    Toolkit extra = toolkit();
    extra.registerTool(stubTool("shell", "denied"));
    assertThatThrownBy(
            () ->
                HarnessFactory.agent(
                    model, new InMemoryAgentStateStore(), extra, middleware, snapshot))
        .isInstanceOf(IllegalStateException.class);
  }

  @Test
  void allWritesSuspendViaToolSuspendExceptionWithoutTwoHopConfirmEvent() {
    CapabilitySnapshot snapshot = currentSnapshot();
    when(authoringService.write(eq(lease), anyString(), any(), eq(ApprovalMode.DEFAULT), any()))
        .thenReturn(
            new DocumentWriteResult.PendingProposal("p1", "document_create", "新建", List.of()));
    Model model =
        model(
            (messages, tools) ->
                ChatResponse.builder()
                    .content(
                        List.of(
                            ToolUseBlock.builder()
                                .id("call-write")
                                .name(AgentToolNames.WRITE_DOC)
                                .input(Map.of("title", "测试", "markdown", "正文"))
                                .build()))
                    .finishReason("tool_calls")
                    .build());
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
          .noneMatch(RequireUserConfirmEvent.class::isInstance)
          .anyMatch(RequireExternalExecutionEvent.class::isInstance);
    }
  }

  @Test
  void captureReadUsesTheFirstPageByDefaultAndRejectsInvalidOffsetsBeforeReading() {
    String captureId = UUID.randomUUID().toString();
    String key = MaterialView.CAPTURE_PREFIX + captureId;
    MaterialView meta =
        MaterialView.builder().id(UUID.randomUUID().toString()).title("摘录").revision(1L).build();
    MaterialContent frozen = new MaterialContent(meta, "正文", null);
    when(materials.freeze(lease, key)).thenReturn(frozen);
    when(materials.content(lease.ownerId(), frozen)).thenReturn("正文");
    var tool = toolkit().getTool(AgentToolNames.READ_REF);
    Map<String, Object> first = Map.of("captureId", captureId);
    var call =
        ToolUseBlock.builder().id("first-page").name(AgentToolNames.READ_REF).input(first).build();
    var param = ToolCallParam.builder().toolUseBlock(call).input(first).build();
    assertThat(tool.callAsync(param).block().getOutput().toString()).contains("正文");
    var invalid =
        ToolCallParam.builder(param).input(Map.of("captureId", captureId, "offset", -1)).build();
    var error = tool.callAsync(invalid).block();
    assertThat(error.getOutput().toString()).contains("offset");
    verify(materials).freeze(lease, key);
    verify(materials).content(lease.ownerId(), frozen);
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
                                    .name(AgentToolNames.SEARCH)
                                    .content("{\"query\":\"目标\",\"scope\":\"knowledge\"}")
                                    .input(Map.of("query", "目标", "scope", "knowledge"))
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
            memory);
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
                    assertThat(
                            messages.stream()
                                .filter(m -> m.getRole() == MsgRole.USER)
                                .map(Msg::getTextContent))
                        .contains(retryHint);
                  }
                  return text();
                }));
    var memory = mock(PersonalMemoryStore.class);
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            memory);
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
    String captureId = UUID.randomUUID().toString();
    String materialId = UUID.randomUUID().toString();
    MaterialView view = MaterialView.builder().id(materialId).title("合成材料").revision(1L).build();
    MaterialContent frozen = new MaterialContent(view, "合成正文", null);
    Set<String> read = new HashSet<>();
    when(materialStore.readMaterialIds(lease.ownerId(), lease.taskId(), lease.goalRevision()))
        .thenAnswer(ignored -> Set.copyOf(read));
    when(materials.freeze(lease, MaterialView.CAPTURE_PREFIX + captureId)).thenReturn(frozen);
    when(materials.content(lease.ownerId(), frozen)).thenReturn("合成正文");
    doAnswer(
            ignored -> {
              read.add(materialId);
              return null;
            })
        .when(materialStore)
        .recordRead(eq(lease), eq(materialId), anyInt(), anyInt());
    var delivery =
        new TaskDelivery(
            tasks, mock(ApprovalStore.class), mock(WorkspaceOutputStore.class), materialStore);
    var requests = new AtomicInteger();
    String link = "[材料](dontskb-material:" + materialId + ")";
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any(), any()))
        .thenReturn(
            model(
                (messages, tools) -> {
                  int call = requests.incrementAndGet();
                  if (call == 2) {
                    assertThat(
                            messages.stream()
                                .filter(m -> m.getRole() == MsgRole.USER)
                                .map(Msg::getTextContent)
                                .reduce((first, second) -> second)
                                .orElse(""))
                        .contains(materialId, AgentToolNames.READ_REF, AgentToolNames.READ_DOC);
                    if (repair) {
                      return ChatResponse.builder()
                          .finishReason("tool_calls")
                          .content(
                              List.of(
                                  ToolUseBlock.builder()
                                      .id("repair-read")
                                      .name(AgentToolNames.READ_REF)
                                      .input(Map.of("captureId", captureId))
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
    var engine = engine(factory, mock(SandboxExecution.class), mock(PersonalMemoryStore.class));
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
                      .isSorted()
                      .containsExactlyInAnyOrderElementsOf(
                          CurrentEngineFixtures.initialTools(currentNames()));
                  return text();
                }));
    var memory = mock(PersonalMemoryStore.class);
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            memory);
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
            .name(AgentToolNames.SEARCH)
            .content("{\"query\":\"first\"}")
            .build();
    var second =
        ToolUseBlock.builder()
            .id("second")
            .name(AgentToolNames.SEARCH)
            .content("{\"query\":\"second\"}")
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
            mock(PersonalMemoryStore.class));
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
    verify(provider, times(1)).stream(anyList(), anyList(), any());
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
                  .contains("preparing:" + AgentToolNames.SEARCH);
              return null;
            })
        .when(budgets)
        .reserveTool(
            eq(lease),
            eq(AgentToolNames.SEARCH),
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
                                        .name(AgentToolNames.SEARCH)
                                        .input(Map.of("query", "topic", "scope", "knowledge"))
                                        .content("{\"query\":\"topic\",\"scope\":\"knowledge\"}")
                                        .build()))
                            .finishReason("tool_calls")
                            .build()
                        : text()));
    var memory = mock(PersonalMemoryStore.class);
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            memory);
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
            eq(AgentToolNames.SEARCH),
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
            memory);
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
            memory);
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

  @Test
  void maxTokensInsideUnclosedRichFenceDiscardsPartialAndRetriesOnceWithRecoveryGuidance() {
    var factory = mock(AgentModelFactory.class);
    Model provider =
        mock(io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel.class);
    when(factory.createBound(any(), any())).thenReturn(provider);
    var attempts = new AtomicInteger();
    when(provider.stream(anyList(), anyList(), any()))
        .thenAnswer(
            invocation -> {
              if (attempts.incrementAndGet() == 1) {
                return Flux.just(
                    new ChatResponse(
                        null,
                        List.of(
                            TextBlock.builder()
                                .text("时间线：\n```dontskb-timeline\n{\"items\":[{\"title\":\"条目一\"")
                                .build()),
                        null,
                        null,
                        null),
                    new ChatResponse(
                        null,
                        List.of(),
                        null,
                        Map.of("openai.response.incomplete_reason", "max_output_tokens"),
                        "incomplete"));
              }
              @SuppressWarnings("unchecked")
              List<Msg> sent = invocation.getArgument(0, List.class);
              assertThat(
                      sent.stream()
                          .filter(m -> m.getRole() == MsgRole.USER)
                          .map(Msg::getTextContent))
                  .anySatisfy(
                      text -> assertThat(text).contains("`dontskb-timeline` 代码块", "残缺回复已丢弃", "严禁"));
              return Flux.just(
                  new ChatResponse(
                      null,
                      List.of(TextBlock.builder().text("精炼摘要答复").build()),
                      null,
                      null,
                      "completed"));
            });
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            mock(PersonalMemoryStore.class));

    EngineRunResult outcome =
        engine.execute(
            runInput(currentSnapshot()),
            textOnlySink(ignored -> {}),
            () -> true,
            CurrentEngineFixtures.completeDelivery());

    assertThat(attempts).hasValue(2);
    verify(streams, times(1)).discardAnswer(lease);
    verify(streams, never()).retryAnswer(lease);
    assertThat(outcome).isInstanceOf(EngineRunResult.Completed.class);
    assertThat(((EngineRunResult.Completed) outcome).candidateAnswer()).isEqualTo("精炼摘要答复");
  }

  @Test
  void maxTokensInCleanProsePreservesPrefixRetriesAndJoinsContinuation() {
    var factory = mock(AgentModelFactory.class);
    Model provider =
        mock(io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel.class);
    when(factory.createBound(any(), any())).thenReturn(provider);
    String prefix =
        "第一部分详细梳理了知识库与代理运行时的核心边界，包括版本化正文树、事务内投影、私有资源归属校验、隔离沙箱检查点以及租约围栏隔离机制，确保所有写入具备幂等与可审计边界。"
            + "第二部分进一步讨论了模型流式输出的终态校验策略：所有提供方必须返回显式终态标记，拒绝静默断流触发未完成工具调用，并在预算预留与结算阶段严守单调性约束。"
            + "第三部分重点说明长回复截断后的体验保障，当纯文本正文在半途触及单次输出上限时，系统应保留前半段已输出内容并引导模型";
    String suffix = "从截断末尾无缝续写并精炼收尾。";
    var attempts = new AtomicInteger();
    when(provider.stream(anyList(), anyList(), any()))
        .thenAnswer(
            invocation -> {
              if (attempts.incrementAndGet() == 1) {
                return Flux.just(
                    new ChatResponse(
                        null, List.of(TextBlock.builder().text(prefix).build()), null, null, null),
                    new ChatResponse(
                        null,
                        List.of(),
                        null,
                        Map.of("openai.response.incomplete_reason", "max_output_tokens"),
                        "incomplete"));
              }
              @SuppressWarnings("unchecked")
              List<Msg> sent = invocation.getArgument(0, List.class);
              assertThat(
                      sent.stream()
                          .filter(m -> m.getRole() == MsgRole.USER)
                          .map(Msg::getTextContent))
                  .anySatisfy(
                      text -> assertThat(text).contains("前半部分已保留", "无缝续写", "系统应保留前半段已输出内容并引导模型"));
              return Flux.just(
                  new ChatResponse(
                      null,
                      List.of(TextBlock.builder().text(suffix).build()),
                      null,
                      null,
                      "completed"));
            });
    var engine =
        engine(
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            mock(PersonalMemoryStore.class));

    EngineRunResult outcome =
        engine.execute(
            runInput(currentSnapshot()),
            textOnlySink(ignored -> {}),
            () -> true,
            CurrentEngineFixtures.completeDelivery());

    assertThat(attempts).hasValue(2);
    verify(streams, times(1)).retryAnswer(lease);
    verify(streams, never()).discardAnswer(lease);
    assertThat(outcome).isInstanceOf(EngineRunResult.Completed.class);
    assertThat(((EngineRunResult.Completed) outcome).candidateAnswer()).isEqualTo(prefix + suffix);
  }
}
