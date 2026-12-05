package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.*;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.application.tavily.TavilyResearch;
import com.donts.backend.agent.application.tavily.dto.*;
import com.donts.backend.agent.application.tavily.port.TavilyGateway;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.mcp.*;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.common.error.*;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.Toolkit;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class TavilyHarnessTest {
  final TaskFence fence = mock(TaskFence.class);
  final TaskBudgetStore budgets = mock(TaskBudgetStore.class);
  final TaskStreamStore streams = mock(TaskStreamStore.class);
  final ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
  final TaskMaterialStore materialStore = mock(TaskMaterialStore.class);
  final TavilyGateway gateway = mock(TavilyGateway.class);
  final TavilyResearch research = mock(TavilyResearch.class);
  final KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
  final AtomicInteger rounds = new AtomicInteger();
  final TavilyTools tavily =
      new TavilyTools(gateway, research, materials, fence, materialStore, Schedulers.immediate());
  RunLease lease;
  RunInput runInput;

  @BeforeEach
  void setup() {
    lease =
        RunLease.builder()
            .runId("run")
            .taskId("task")
            .conversationId("conversation")
            .ownerId("owner")
            .sessionDigest("digest")
            .fencing(1)
            .goalRevision(1)
            .build();
    runInput =
        CurrentEngineFixtures.runInput(
            lease, "检索Java25文档", CurrentEngineFixtures.snapshot(lease, false, true));
    when(budgets.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(600000, 128));
    when(fence.fenced(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());
    when(materialStore.materialViews(any())).thenReturn(List.of());
    when(gateway.available(any(), any())).thenReturn(true);
    when(gateway.execute(any(), any(), any(), any(), any()))
        .thenReturn(new TavilyResponse(null, "completed", "真实工具证据"));
    MaterialView view =
        MaterialView.builder()
            .id("material-id")
            .title("Tavily 网络搜索")
            .externalSource("tavily:source")
            .build();
    when(materials.external(any(), anyString(), anyString(), anyString(), anyString(), any()))
        .thenReturn(new MaterialContent(view, "真实工具证据", null));
  }

  AgentScopeEngine engine(boolean callTool) {
    Model model =
        new Model() {
          public String getModelName() {
            return "deterministic";
          }

          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            return Flux.defer(
                () -> {
                  if (rounds.incrementAndGet() == 1 && callTool) {
                    ToolUseBlock call =
                        ToolUseBlock.builder()
                            .id("call")
                            .name("tavily_search")
                            .input(Map.of("query", "Java25"))
                            .content("{\"query\":\"Java25\"}")
                            .build();
                    return Flux.just(
                        ChatResponse.builder()
                            .content(List.of(call))
                            .finishReason("tool_calls")
                            .build());
                  }
                  if (callTool) {
                    List<String> feedback =
                        messages.stream()
                            .flatMap(m -> m.getContent().stream())
                            .filter(b -> b instanceof ToolResultBlock)
                            .map(b -> (ToolResultBlock) b)
                            .flatMap(b -> b.getOutput().stream())
                            .filter(b -> b instanceof TextBlock)
                            .map(b -> ((TextBlock) b).getText())
                            .toList();
                    assertThat(feedback).anyMatch(t -> t.contains("真实工具证据"));
                  }
                  return Flux.just(
                      ChatResponse.builder()
                          .content(List.of(TextBlock.builder().text("依据工具材料给出回答").build()))
                          .finishReason("stop")
                          .build());
                });
          }
        };
    AgentModelFactory factory = mock(AgentModelFactory.class);
    when(factory.createBound(any(), any())).thenReturn(model);
    PersonalMemoryStore memory = mock(PersonalMemoryStore.class);
    KnowledgeTools knowledge = mock(KnowledgeTools.class);
    Toolkit core = CurrentEngineFixtures.core(lease, true);
    when(knowledge.toolkit(any())).thenReturn(core);
    McpTools mcp = CurrentEngineFixtures.mcp(lease);
    McpActionTools action = CurrentEngineFixtures.action(lease);
    CaptureTools capture = mock(CaptureTools.class);
    when(capture.toolkit(any())).thenReturn(new Toolkit());
    ApprovalResumption approval = mock(ApprovalResumption.class);
    when(approval.input(any(), any(), any(), any())).thenAnswer(i -> i.getArgument(2));
    return new AgentScopeEngine(
        memory,
        knowledge,
        mcp,
        action,
        CurrentEngineFixtures.documentReads(lease),
        CurrentEngineFixtures.documentCandidates(),
        CurrentEngineFixtures.artifact(lease),
        capture,
        tavily,
        approval,
        new InMemoryAgentStateStore(),
        fence,
        budgets,
        streams,
        history,
        materialStore,
        Schedulers.immediate(),
        factory,
        mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
        CurrentEngineFixtures.selections(lease),
        CurrentEngineFixtures.gate(),
        null,
        CurrentEngineFixtures.resultReader(),
        null,
        null,
        CurrentEngineFixtures.emptyDispatcher(),
        CurrentEngineFixtures.emptyBridge(),
        mock(com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages.class),
        null,
        null,
        null,
        AgentTracer.noop());
  }

  @Test
  void realHarnessDispatchesTheRegisteredToolAndReservesItsBudget() {
    EngineRunResult result =
        engine(true)
            .execute(
                runInput,
                mock(StreamSink.class),
                () -> true,
                CurrentEngineFixtures.completeDelivery());
    assertThat(result)
        .isInstanceOfSatisfying(
            EngineRunResult.Completed.class,
            completed -> assertThat(completed.candidateAnswer()).isEqualTo("依据工具材料给出回答"));
    verify(budgets)
        .reserveTool(
            eq(lease), eq("tavily_search"), anyString(), anyString(), eq(false), eq(false));
    verify(gateway).execute(any(), any(), any(), any(), any());
    verify(materials)
        .external(eq(lease), anyString(), startsWith("tavily:"), anyString(), anyString(), any());
    assertThat(rounds).hasValue(2);
  }

  @Test
  void exhaustedBudgetStopsBeforeTheProviderRequest() {
    doThrow(new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED))
        .when(budgets)
        .reserveTool(
            eq(lease), eq("tavily_search"), anyString(), anyString(), eq(false), eq(false));
    assertThatThrownBy(
            () ->
                engine(true)
                    .execute(
                        runInput,
                        mock(StreamSink.class),
                        () -> true,
                        CurrentEngineFixtures.completeDelivery()))
        .isInstanceOf(BusinessException.class);
    verify(gateway, never()).execute(any(), any(), any(), any(), any());
  }

  @Test
  void modelFinalAnswerCannotCompleteAnUnfinishedRemoteResearch() {
    doThrow(new TavilyResearchIncompleteException(TavilyResearchState.SUBMITTED))
        .when(research)
        .requireSettled(lease);
    assertThatThrownBy(
            () ->
                engine(false)
                    .execute(
                        runInput,
                        mock(StreamSink.class),
                        () -> true,
                        answer -> {
                          research.requireSettled(lease);
                          return CurrentEngineFixtures.completeDelivery().apply(answer);
                        }))
        .isInstanceOf(TavilyResearchIncompleteException.class);
  }
}
