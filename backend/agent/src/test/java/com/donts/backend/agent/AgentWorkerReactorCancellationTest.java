package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.LoopProgressGuard;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.execution.TaskRunner;
import com.donts.backend.agent.application.execution.port.DocumentWorkflowRunner;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.AgentScopeEngine;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.execution.task.AgentLeaseKeeper;
import com.donts.backend.agent.infrastructure.execution.task.AgentWorker;
import com.donts.backend.agent.infrastructure.execution.task.BoundedAgentIo;
import com.donts.backend.identity.api.ExecutionIdentity;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.state.InMemoryAgentStateStore;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class AgentWorkerReactorCancellationTest {
  @Test
  void workerStopCancelsActualEngineProducerBeforeSlowCommitReturns() throws Exception {
    UnifiedHarnessTest fixture = new UnifiedHarnessTest();
    TaskStore tasks = fixture.tasks;
    TaskFence fence = fixture.fence;
    TaskBudgetStore budgets = fixture.budgets;
    TaskStreamStore streams = fixture.streams;
    ExecutionHistoryStore history = fixture.history;
    TaskMaterialStore materialStore = fixture.materialStore;
    RunLease lease = fixture.lease;
    when(tasks.claim()).thenReturn(Optional.of(lease), Optional.empty());
    when(materialStore.materialViews(lease)).thenReturn(List.of());
    doAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get())
        .when(fence)
        .fenced(eq(lease), any());
    CountDownLatch sqlEntered = new CountDownLatch(1);
    CountDownLatch releaseSql = new CountDownLatch(1);
    CountDownLatch sourceStopped = new CountDownLatch(1);
    doAnswer(
            invocation -> {
              sqlEntered.countDown();
              releaseSql.await();
              return null;
            })
        .when(streams)
        .appendDeltas(eq(lease), any());
    Model scripted =
        new Model() {
          public String getModelName() {
            return "deterministic";
          }

          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            return Flux.just(
                    ChatResponse.builder()
                        .content(List.of(TextBlock.builder().text("x".repeat(4096)).build()))
                        .build(),
                    ChatResponse.builder()
                        .content(List.of(TextBlock.builder().text("y".repeat(4096)).build()))
                        .build())
                .concatWith(Flux.never())
                .doFinally(signal -> sourceStopped.countDown());
          }
        };
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any(), any())).thenReturn(scripted);
    var identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);
    try (BoundedAgentIo io = new BoundedAgentIo();
        AgentLeaseKeeper keeper = new AgentLeaseKeeper(tasks, budgets, identity)) {
      var scheduler = Schedulers.fromExecutorService(io);
      try {
        var names = new java.util.HashSet<String>(AgentToolNames.CORE_NAMES);
        names.removeAll(
            java.util.Set.of(
                "prepare_document_artifact",
                "inspect_document_artifact",
                "list_connection_tools",
                "query_connection",
                "list_connection_actions",
                "prepare_connection_action"));
        names.addAll(
            java.util.Set.of(
                "revise_document_candidate",
                "discard_document_candidate",
                "read_execution_result"));
        var asks = new java.util.HashSet<String>(names);
        asks.retainAll(AgentToolNames.WRITES);
        var snapshot =
            CapabilitySnapshot.builder()
                .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
                .taskId("task")
                .admissionGoalRevision(1)
                .toolNames(names)
                .askToolNames(asks)
                .artifactKinds(java.util.Set.of())
                .mcpScopes(List.of())
                .skills(List.of())
                .sandboxEnabled(false)
                .executionInputs(
                    com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
                .build();
        RunInput runInput =
            RunInput.builder()
                .lease(lease)
                .goal("统一目标")
                .modelId("m")
                .modelVersion("v")
                .policy(CurrentEngineFixtures.policy(lease))
                .capabilities(snapshot)
                .build();
        when(tasks.loadRunInput(lease)).thenReturn(runInput);
        var core = new io.agentscope.core.tool.Toolkit();
        for (String name : names) {
          if (!name.equals("read_execution_result")) {
            core.registerTool(
                new io.agentscope.core.tool.SchemaOnlyTool(
                    name,
                    "test",
                    java.util.Map.of("type", "object", "properties", java.util.Map.of())));
          }
        }
        var knowledge =
            mock(com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools.class);
        when(knowledge.toolkit(lease)).thenReturn(core);
        var artifactTools =
            mock(com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools.class);
        when(artifactTools.toolkit(eq(lease), any(), any()))
            .thenReturn(new io.agentscope.core.tool.Toolkit());
        var capture =
            mock(com.donts.backend.agent.infrastructure.engine.capture.CaptureTools.class);
        when(capture.toolkit(lease)).thenReturn(new io.agentscope.core.tool.Toolkit());
        var mcp = mock(com.donts.backend.agent.infrastructure.engine.mcp.McpTools.class);
        when(mcp.toolkit(lease)).thenReturn(new io.agentscope.core.tool.Toolkit());
        var action = mock(com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools.class);
        when(action.toolkit(lease)).thenReturn(new io.agentscope.core.tool.Toolkit());
        var reader =
            mock(com.donts.backend.agent.infrastructure.engine.context.ResultReadTool.class);
        var readerTools = new io.agentscope.core.tool.Toolkit();
        readerTools.registerTool(
            new io.agentscope.core.tool.SchemaOnlyTool(
                "read_execution_result",
                "test",
                java.util.Map.of("type", "object", "properties", java.util.Map.of())));
        when(reader.toolkit(lease)).thenReturn(readerTools);
        var selections = mock(com.donts.backend.agent.application.model.TaskModelSelections.class);
        var binding =
            com.donts.backend.agent.application.model.dto.ModelRequestBinding.builder()
                .requestId("request")
                .ownerId("owner")
                .model(
                    new com.donts.backend.agent.application.model.dto.ModelView(
                        "m", "m", "v", true, "responses"))
                .options(
                    com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults())
                .remaining(new ExecutionBudgetRemaining(600000, 128))
                .dispatchAllowed(true)
                .build();
        when(selections.beginRequest(eq(lease), anyString(), anyBoolean())).thenReturn(binding);
        var engine =
            new AgentScopeEngine(
                mock(com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class),
                knowledge,
                mcp,
                action,
                CurrentEngineFixtures.documentReads(lease),
                CurrentEngineFixtures.documentCandidates(),
                artifactTools,
                capture,
                fixture.tavily,
                new ApprovalResumption(
                    mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
                new InMemoryAgentStateStore(),
                fence,
                budgets,
                streams,
                history,
                materialStore,
                scheduler,
                factory,
                mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
                selections,
                new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate(),
                null,
                reader,
                null,
                null,
                CurrentEngineFixtures.emptyDispatcher(),
                CurrentEngineFixtures.emptyBridge(),
                mock(
                    com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages
                        .class),
                null,
                null,
                null,
                AgentTracer.noop());
        var delivery = mock(TaskDelivery.class);
        when(delivery.ensureRequirements(any())).thenReturn(List.of());
        @SuppressWarnings("unchecked")
        ObjectProvider<DocumentWorkflowRunner> workflows = mock(ObjectProvider.class);
        TaskRunner runner =
            new TaskRunner(tasks, delivery, engine, workflows, identity, new LoopProgressGuard());
        @SuppressWarnings("unchecked")
        ObjectProvider<AgentLeaseKeeper> keeperProvider = mock(ObjectProvider.class);
        when(keeperProvider.getIfAvailable()).thenReturn(keeper);
        AgentWorker worker =
            new AgentWorker(tasks, budgets, streams, runner, identity, null, keeperProvider);
        worker.start();
        try {
          assertThat(sqlEntered.await(5, TimeUnit.SECONDS)).isTrue();
          Thread.sleep(150);
          worker.stop();
          assertThat(sourceStopped.await(2, TimeUnit.SECONDS)).isTrue();
          long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(2);
          while (io.getActiveCount() != 0 && System.nanoTime() < deadline) {
            Thread.sleep(10);
          }
          assertThat(io.getActiveCount()).isZero();
          verify(tasks, timeout(2000)).finish(eq(lease), any(), anyString());
          assertThat(releaseSql.getCount()).isEqualTo(1);
        } finally {
          releaseSql.countDown();
          worker.stop();
        }
      } finally {
        scheduler.dispose();
      }
    }
  }
}
