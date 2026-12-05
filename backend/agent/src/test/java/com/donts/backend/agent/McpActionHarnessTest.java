package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.event.RequireExternalExecutionEvent;
import io.agentscope.core.event.RequireUserConfirmEvent;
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
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.ToolSuspendException;
import io.agentscope.core.tool.Toolkit;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

class McpActionHarnessTest {
  @Test
  void formalWriteToolSuspendsInOneHopViaToolSuspendException() {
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
            .budgetEpoch(1)
            .limits(ExecutionLimits.defaults())
            .initialOptions(ModelExecutionOptions.defaults())
            .build();
    var baseSnapshot = CurrentEngineFixtures.snapshot(lease, false, false);
    Set<String> names = new HashSet<>(baseSnapshot.toolNames());
    names.addAll(Set.of("list_connection_actions", "prepare_connection_action"));
    Set<String> asks = new HashSet<>(names);
    asks.retainAll(AgentToolNames.WRITES);
    CapabilitySnapshot snapshot =
        baseSnapshot.toBuilder()
            .toolNames(names)
            .askToolNames(asks)
            .mcpScopes(List.of(mock(McpScope.class)))
            .build();
    var toolkit = new Toolkit();
    for (String name : snapshot.toolNames()) {
      ToolBase.Builder def =
          ToolBase.builder()
              .name(name)
              .description("fixture")
              .inputSchema(Map.of("type", "object", "properties", Map.of()));
      toolkit.registerTool(
          new ToolBase(def) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
              if ("prepare_connection_action".equals(name)) {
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
            if (messages.stream()
                .anyMatch(
                    message ->
                        message.getContentBlocks(ToolResultBlock.class).stream()
                            .anyMatch(block -> block.getId().equals("propose")))) {
              return Flux.just(
                  ChatResponse.builder()
                      .content(List.of(TextBlock.builder().text("检查剩余目标后交付").build()))
                      .finishReason("stop")
                      .build());
            }
            return Flux.just(
                ChatResponse.builder()
                    .content(
                        List.of(
                            ToolUseBlock.builder()
                                .id("propose")
                                .name("prepare_connection_action")
                                .input(Map.of())
                                .content("{}")
                                .build()))
                    .finishReason("tool_calls")
                    .build());
          }
        };
    var budgets = mock(TaskBudgetStore.class);
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600000, 100));
    var middleware =
        new TaskExecutionMiddleware(
            budgets,
            mock(ExecutionHistoryStore.class),
            lease,
            policy,
            snapshot,
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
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
                          .content(
                              ToolResultBlock.text("正式业务回执")
                                  .withIdAndName("propose", "prepare_connection_action"))
                          .build()),
                  ctx)
              .collectList()
              .block(java.time.Duration.ofSeconds(10));
      assertThat(completed).anyMatch(AgentResultEvent.class::isInstance);
    }
  }
}
