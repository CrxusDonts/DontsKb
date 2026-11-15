package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.RequireUserConfirmEvent;
import io.agentscope.core.message.*;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.SchemaOnlyTool;
import io.agentscope.core.tool.Toolkit;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class EditHarnessTest {
  @Test
  void currentDocumentApprovalUsesReferencePromptAndSuspendsUntilAFormalReceipt() {
    var lease =
        ExecutionLease.builder()
            .runId("run")
            .taskId("task")
            .conversationId("conversation")
            .ownerId("owner")
            .sessionDigest("digest")
            .fencing(1)
            .goal("修改")
            .goalRevision(1)
            .modelId("m")
            .modelVersion("v")
            .history(HistoryWindow.freeze(List.of()))
            .kind(TaskKind.AGENT)
            .previousOutput("")
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .budgetEpoch(1)
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .build())
            .build();
    var snapshot = PromptFixtures.snapshot(java.util.Set.of(), false, false, false);
    var toolkit = new Toolkit();
    for (String name : snapshot.toolNames()) {
      if (!"apply_document_candidate".equals(name)) {
        toolkit.registerTool(
            new SchemaOnlyTool(name, name, Map.of("type", "object", "properties", Map.of())));
      }
    }
    toolkit.registerTool(
        new SchemaOnlyTool(
            "apply_document_candidate",
            "准备修改并等用户确认",
            Map.of("type", "object", "properties", Map.of())));
    Model model =
        new Model() {
          public String getModelName() {
            return "contract";
          }

          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            assertThat(messages.getFirst().getTextContent()).contains("candidateRef");
            assertThat(tools)
                .extracting(ToolSchema::getName)
                .containsExactlyInAnyOrderElementsOf(snapshot.toolNames());
            if (messages.stream()
                .anyMatch(
                    message ->
                        message.getContentBlocks(ToolResultBlock.class).stream()
                            .anyMatch(block -> block.getId().equals("propose")))) {
              assertThat(messages.getFirst().getTextContent())
                  .contains("批准前只说已准备", "status=applied", "正式回执", "不再等待确认");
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
                                .name("apply_document_candidate")
                                .input(Map.of())
                                .content("{}")
                                .build()))
                    .finishReason("tool_calls")
                    .build());
          }
        };
    var tasks = mock(TaskStore.class);
    when(tasks.remaining(any()))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(600000, 100));
    var middleware =
        new TaskExecutionMiddleware(
            tasks,
            lease,
            () -> true,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
    try (var harness =
        HarnessFactory.agent(model, new InMemoryAgentStateStore(), toolkit, middleware, snapshot)) {
      var events =
          harness
              .streamEvents("修改", RuntimeContext.builder().userId("owner").sessionId("run").build())
              .collectList()
              .block(java.time.Duration.ofSeconds(10));
      assertThat(events).filteredOn(e -> e instanceof RequireUserConfirmEvent).hasSize(1);
      var event =
          (RequireUserConfirmEvent)
              events.stream()
                  .filter(e -> e instanceof RequireUserConfirmEvent)
                  .findFirst()
                  .orElseThrow();
      assertThat(event.getToolCalls())
          .extracting(ToolUseBlock::getName)
          .contains("apply_document_candidate");
      var ctx = RuntimeContext.builder().userId("owner").sessionId("run").build();
      var resumed =
          harness
              .streamEvents(
                  List.of(
                      Msg.builder()
                          .role(MsgRole.USER)
                          .metadata(
                              Map.of(
                                  Msg.METADATA_CONFIRM_RESULTS,
                                  List.of(
                                      new io.agentscope.core.event.ConfirmResult(
                                          true, event.getToolCalls().getFirst()))))
                          .build()),
                  ctx)
              .collectList()
              .block(java.time.Duration.ofSeconds(10));
      assertThat(resumed)
          .anyMatch(e -> e instanceof io.agentscope.core.event.RequireExternalExecutionEvent);
      var completed =
          harness
              .streamEvents(
                  List.of(
                      Msg.builder()
                          .role(MsgRole.TOOL)
                          .content(
                              ToolResultBlock.text("正式业务回执")
                                  .withIdAndName("propose", "apply_document_candidate"))
                          .build()),
                  ctx)
              .collectList()
              .block(java.time.Duration.ofSeconds(10));
      assertThat(completed).anyMatch(e -> e instanceof io.agentscope.core.event.AgentResultEvent);
    }
  }
}
