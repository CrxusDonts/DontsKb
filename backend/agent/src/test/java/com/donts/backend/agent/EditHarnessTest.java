package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.AgentScopeToolBridge;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.event.RequireExternalExecutionEvent;
import io.agentscope.core.event.RequireUserConfirmEvent;
import io.agentscope.core.message.*;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.ToolSuspendException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

class EditHarnessTest {
  @ParameterizedTest
  @ValueSource(strings = {AgentToolNames.EDIT_DOC, AgentToolNames.CAPTURE})
  void approvalResumesWithTheSameToolsAndFormalReceipt(String action) {
    var lease =
        RunLease.builder()
            .runId("run")
            .taskId("task")
            .conversationId("conversation")
            .ownerId("owner")
            .sessionDigest("digest")
            .fencing(1)
            .goalRevision(1)
            .build();
    var policy =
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
    var snapshot = PromptFixtures.snapshot(java.util.Set.of(), false, false, false);
    var toolkit =
        new com.donts.backend.agent.infrastructure.engine.ToolSearch(
                null, null, Schedulers.immediate())
            .toolkit(lease, snapshot.toolNames(), false);
    new AgentScopeToolBridge(mock(ToolDispatcher.class), Schedulers.immediate())
        .attach(
            toolkit,
            lease,
            snapshot,
            () -> true,
            null,
            new AtomicReference<>(),
            new AtomicReference<>());
    for (String name : snapshot.toolNames()) {
      if (AgentToolNames.TOOL_SEARCH.equals(name)) {
        continue;
      }
      ToolBase.Builder def =
          ToolBase.builder()
              .name(name)
              .description(name)
              .inputSchema(Map.of("type", "object", "properties", Map.of()));
      toolkit.registerTool(
          new ToolBase(def) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
              if (action.equals(name)) {
                return Mono.error(new ToolSuspendException("awaiting_approval"));
              }
              return Mono.just(ToolResultBlock.text("{}"));
            }
          });
    }
    Model model =
        new Model() {
          public String getModelName() {
            return "contract";
          }

          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            var receipts =
                messages.stream()
                    .flatMap(message -> message.getContentBlocks(ToolResultBlock.class).stream())
                    .map(ToolResultBlock::getId)
                    .toList();
            var expected = CurrentEngineFixtures.initialTools(snapshot.toolNames());
            if (receipts.contains("load")) {
              expected.add(action);
            }
            assertThat(tools)
                .extracting(ToolSchema::getName)
                .isSorted()
                .containsExactlyInAnyOrderElementsOf(expected);
            if (receipts.contains("propose")) {
              assertThat(expected).contains(action);
              return Flux.just(
                  ChatResponse.builder()
                      .content(List.of(TextBlock.builder().text("检查剩余目标后交付").build()))
                      .finishReason("stop")
                      .build());
            }
            boolean load = !expected.contains(action);
            var call =
                ToolUseBlock.builder()
                    .id(load ? "load" : "propose")
                    .name(load ? AgentToolNames.TOOL_SEARCH : action)
                    .input(load ? Map.of("query", action) : Map.of())
                    .build();
            return Flux.just(
                ChatResponse.builder().content(List.of(call)).finishReason("tool_calls").build());
          }
        };
    var tasks = mock(TaskBudgetStore.class);
    when(tasks.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600000, 100));
    var middleware =
        new TaskExecutionMiddleware(
            tasks,
            mock(ExecutionHistoryStore.class),
            lease,
            policy,
            snapshot,
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            java.util.Set.of(),
            null);
    try (var harness =
        HarnessFactory.agent(model, new InMemoryAgentStateStore(), toolkit, middleware, snapshot)) {
      var ctx = RuntimeContext.builder().userId("owner").sessionId("run").build();
      var events =
          harness.streamEvents("修改", ctx).collectList().block(java.time.Duration.ofSeconds(10));
      assertThat(events)
          .noneMatch(RequireUserConfirmEvent.class::isInstance)
          .anyMatch(RequireExternalExecutionEvent.class::isInstance);
      var completed =
          harness
              .streamEvents(
                  List.of(
                      Msg.builder()
                          .role(MsgRole.TOOL)
                          .content(ToolResultBlock.text("正式业务回执").withIdAndName("propose", action))
                          .build()),
                  ctx)
              .collectList()
              .block(java.time.Duration.ofSeconds(10));
      assertThat(completed).anyMatch(AgentResultEvent.class::isInstance);
    }
  }
}
