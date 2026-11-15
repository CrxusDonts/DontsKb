package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.engine.AgentScopeEngine;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.completion.CompletionReviewer;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelProperties;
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
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class AgentWorkerReactorCancellationTest {
  @Test
  void workerStopCancelsActualEngineProducerBeforeSlowCommitReturns() throws Exception {
    UnifiedHarnessTest fixture = new UnifiedHarnessTest();
    TaskStore tasks = fixture.tasks;
    var properties = new AgentModelProperties();
    var lease = fixture.lease;
    when(tasks.claim()).thenReturn(Optional.of(lease), Optional.empty());
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(
            new ConversationSnapshot(
                null, List.of(TaskView.builder().id("task").materials(List.of()).build()), 0));
    doAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get())
        .when(tasks)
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
        .when(tasks)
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
    when(factory.createBound(any())).thenReturn(scripted);
    var identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);
    try (BoundedAgentIo io = new BoundedAgentIo();
        AgentLeaseKeeper keeper = new AgentLeaseKeeper(tasks, identity)) {
      var scheduler = Schedulers.fromExecutorService(io);
      try {
        var names =
            new java.util.HashSet<String>(
                com.donts.backend.agent.infrastructure.engine.AgentToolCatalog.CORE_NAMES);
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
        asks.retainAll(com.donts.backend.agent.infrastructure.engine.AgentToolCatalog.WRITES);
        var snapshot =
            com.donts.backend.agent.application.task.dto.CapabilitySnapshot.builder()
                .schemaVersion(1)
                .toolContractVersion(2)
                .taskId("task")
                .admissionGoalRevision(1)
                .kind(com.donts.backend.agent.domain.task.model.TaskKind.AGENT)
                .toolNames(names)
                .askToolNames(asks)
                .artifactKinds(java.util.Set.of())
                .mcpScopes(List.of())
                .skills(List.of())
                .sandboxEnabled(false)
                .executionInputs(
                    com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
                .build();
        var capabilities =
            mock(com.donts.backend.agent.application.capability.port.CapabilityStore.class);
        when(capabilities.find("owner", "task")).thenReturn(Optional.of(snapshot));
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
        var candidateV2 =
            mock(com.donts.backend.agent.infrastructure.engine.contentedit.CandidateToolsV2.class);
        when(candidateV2.toolkit(eq(lease), any()))
            .thenReturn(new io.agentscope.core.tool.Toolkit());
        var artifactV2 =
            mock(com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactToolsV2.class);
        when(artifactV2.toolkit(eq(lease), any(), any()))
            .thenReturn(new io.agentscope.core.tool.Toolkit());
        var capture =
            mock(com.donts.backend.agent.infrastructure.engine.capture.CaptureTools.class);
        when(capture.toolkit(lease)).thenReturn(new io.agentscope.core.tool.Toolkit());
        var mcp = mock(com.donts.backend.agent.infrastructure.engine.mcp.McpTools.class);
        when(mcp.toolkitV2(lease)).thenReturn(new io.agentscope.core.tool.Toolkit());
        var action = mock(com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools.class);
        when(action.toolkitV2(lease)).thenReturn(new io.agentscope.core.tool.Toolkit());
        var engine =
            new AgentScopeEngine(
                properties,
                mock(com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class),
                knowledge,
                mcp,
                action,
                fixture.edit,
                fixture.candidateTools,
                ArtifactFixtures.tools(),
                capture,
                fixture.tavily,
                new ApprovalResumption(
                    mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
                mock(CompletionReviewer.class),
                new InMemoryAgentStateStore(),
                tasks,
                scheduler,
                factory,
                mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
                capabilities,
                candidateV2,
                artifactV2);
        var reader =
            mock(com.donts.backend.agent.infrastructure.engine.context.ResultReadTool.class);
        var readerTools = new io.agentscope.core.tool.Toolkit();
        readerTools.registerTool(
            new io.agentscope.core.tool.SchemaOnlyTool(
                "read_execution_result",
                "test",
                java.util.Map.of("type", "object", "properties", java.util.Map.of())));
        when(reader.toolkit(lease)).thenReturn(readerTools);
        engine.setResultReadTool(reader);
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
                .remaining(
                    new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(
                        600000, 128))
                .dispatchAllowed(true)
                .build();
        when(selections.beginRequest(eq(lease), anyString(), anyBoolean())).thenReturn(binding);
        engine.setModelSelections(selections);
        engine.setModelGate(
            new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
        AgentWorker worker = new AgentWorker(tasks, engine, identity);
        worker.setLeaseKeeper(keeper);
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
          verify(tasks, timeout(2000)).finish(eq(lease), isNull(), anyString());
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
