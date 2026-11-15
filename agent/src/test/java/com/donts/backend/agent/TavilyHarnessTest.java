package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.*;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.tavily.TavilyResearch;
import com.donts.backend.agent.application.tavily.dto.*;
import com.donts.backend.agent.application.tavily.port.TavilyGateway;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.completion.CompletionReviewer;
import com.donts.backend.agent.infrastructure.engine.contentedit.CandidateTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.EditTools;
import com.donts.backend.agent.infrastructure.engine.mcp.*;
import com.donts.backend.agent.infrastructure.engine.model.*;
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
  final TaskStore tasks = mock(TaskStore.class);
  final TavilyGateway gateway = mock(TavilyGateway.class);
  final TavilyResearch research = mock(TavilyResearch.class);
  final KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
  final AtomicInteger rounds = new AtomicInteger();
  final AgentModelProperties properties = new AgentModelProperties();
  final TavilyTools tavily =
      new TavilyTools(gateway, research, materials, tasks, Schedulers.immediate());
  ExecutionLease lease;

  @BeforeEach
  void setup() {
    lease =
        ExecutionLease.builder()
            .runId("run")
            .taskId("task")
            .conversationId("conversation")
            .ownerId("owner")
            .sessionDigest("digest")
            .fencing(1)
            .goal("检索Java25文档")
            .goalRevision(1)
            .modelId("fixture-profile")
            .modelVersion("fixture-version")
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
    when(tasks.remaining(lease))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(600000, 128));
    when(tasks.fenced(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());
    when(gateway.available(any(), any())).thenReturn(true);
    when(gateway.execute(any(), any(), any(), any(), any()))
        .thenReturn(new TavilyResponse(null, "completed", "真实工具证据"));
    MaterialView view =
        MaterialView.builder()
            .id("material-id")
            .title("Tavily 网络搜索")
            .externalSource("tavily:source")
            .build();
    when(materials.external(any(), anyString(), anyString(), anyString(), anyString()))
        .thenReturn(new MaterialContent(view, "真实工具证据", null));
    TaskView task = TaskView.builder().id("task").kind("agent").materials(List.of()).build();
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(new ConversationSnapshot(null, List.of(task), 0));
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
    when(factory.createBound(any())).thenReturn(model);
    PersonalMemoryStore memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    KnowledgeTools knowledge = mock(KnowledgeTools.class);
    Toolkit core = CurrentEngineFixtures.core(lease, true);
    when(knowledge.toolkit(any())).thenReturn(core);
    McpTools mcp = CurrentEngineFixtures.mcp(lease);
    McpActionTools action = CurrentEngineFixtures.action(lease);
    EditTools edit = mock(EditTools.class);
    when(edit.toolkit(any())).thenReturn(new Toolkit());
    CaptureTools capture = mock(CaptureTools.class);
    when(capture.toolkit(any())).thenReturn(new Toolkit());
    ApprovalResumption approval = mock(ApprovalResumption.class);
    when(approval.input(any(), any(), any())).thenAnswer(i -> i.getArgument(2));
    var engine =
        new AgentScopeEngine(
            properties,
            memory,
            knowledge,
            mcp,
            action,
            edit,
            candidateTools(),
            ArtifactFixtures.tools(),
            capture,
            tavily,
            approval,
            mock(CompletionReviewer.class),
            new InMemoryAgentStateStore(),
            tasks,
            Schedulers.immediate(),
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            CurrentEngineFixtures.capabilities(lease, false, true),
            CurrentEngineFixtures.candidate(lease),
            CurrentEngineFixtures.artifact(lease));
    CurrentEngineFixtures.model(engine, lease);
    return engine;
  }

  CandidateTools candidateTools() {
    CandidateTools tools = mock(CandidateTools.class);
    when(tools.settlement(any()))
        .thenReturn(
            new com.donts.backend.agent.application.content.dto.CandidateSettlement("clear", null));
    return tools;
  }

  @Test
  void realHarnessDispatchesTheRegisteredToolAndReservesItsBudget() {
    assertThat(engine(true).execute(lease, t -> {}, () -> true).answer()).isEqualTo("依据工具材料给出回答");
    verify(tasks)
        .reserveTool(
            eq(lease), eq("tavily_search"), anyString(), anyString(), eq(false), eq(false));
    verify(gateway).execute(any(), any(), any(), any(), any());
    verify(materials)
        .external(eq(lease), anyString(), startsWith("tavily:"), anyString(), anyString());
    assertThat(rounds).hasValue(2);
  }

  @Test
  void exhaustedBudgetStopsBeforeTheProviderRequest() {
    doThrow(new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED))
        .when(tasks)
        .reserveTool(
            eq(lease), eq("tavily_search"), anyString(), anyString(), eq(false), eq(false));
    assertThatThrownBy(() -> engine(true).execute(lease, t -> {}, () -> true))
        .isInstanceOf(BusinessException.class);
    verify(gateway, never()).execute(any(), any(), any(), any(), any());
  }

  @Test
  void modelFinalAnswerCannotCompleteAnUnfinishedRemoteResearch() {
    doThrow(new TavilyResearchIncompleteException(TavilyResearchState.SUBMITTED))
        .when(research)
        .requireSettled(lease);
    assertThatThrownBy(() -> engine(false).execute(lease, t -> {}, () -> true))
        .isInstanceOf(TavilyResearchIncompleteException.class);
  }
}
