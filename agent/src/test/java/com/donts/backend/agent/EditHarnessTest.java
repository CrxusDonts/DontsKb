package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.TaskKindResolver;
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
  void autoChoiceStillSuspendsAtOriginalEditPermissionBoundary() {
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
            .kind("auto")
            .previousOutput("")
            .build();
    var toolkit = new Toolkit();
    toolkit.registerTool(
        new SchemaOnlyTool(
            "prepare_document_edit",
            "准备修改并等用户确认",
            Map.of("type", "object", "properties", Map.of())));
    Model model =
        new Model() {
          public String getModelName() {
            return "contract";
          }

          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            if (tools.stream().anyMatch(tool -> tool.getName().equals("choose_task_kind"))) {
              return Flux.just(
                  ChatResponse.builder()
                      .content(
                          List.of(
                              ToolUseBlock.builder()
                                  .id("choose")
                                  .name("choose_task_kind")
                                  .input(Map.of("kind", "edit", "reason", "修改文章"))
                                  .build()))
                      .finishReason("tool_calls")
                      .build());
            }
            assertThat(messages.getFirst().getTextContent()).contains("操作判别字段为type", "实际调用");
            assertThat(tools)
                .extracting(ToolSchema::getName)
                .containsExactly("prepare_document_edit");
            if (messages.stream()
                .anyMatch(
                    message ->
                        message.getContentBlocks(ToolResultBlock.class).stream()
                            .anyMatch(block -> block.getId().equals("propose")))) {
              assertThat(messages.getFirst().getTextContent())
                  .contains("用户确认前", "恢复后", "回执对应修改已生效");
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
                                .name("prepare_document_edit")
                                .input(Map.of())
                                .content("{}")
                                .build()))
                    .finishReason("tool_calls")
                    .build());
          }
        };
    var resolution =
        new TaskKindResolver(Schedulers.immediate())
            .resolve(model, lease.goal(), 1, 0, false, () -> true);
    assertThat(resolution.kind()).isEqualTo("edit");
    lease = lease.toBuilder().kind(resolution.kind()).build();
    var middleware =
        new TaskExecutionMiddleware(
            mock(TaskStore.class), lease, () -> true, Schedulers.immediate());
    try (var harness =
        HarnessFactory.edit(model, new InMemoryAgentStateStore(), toolkit, middleware)) {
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
          .contains("prepare_document_edit");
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
                                  .withIdAndName("propose", "prepare_document_edit"))
                          .build()),
                  ctx)
              .collectList()
              .block(java.time.Duration.ofSeconds(10));
      assertThat(completed).anyMatch(e -> e instanceof io.agentscope.core.event.AgentResultEvent);
    }
  }
}
