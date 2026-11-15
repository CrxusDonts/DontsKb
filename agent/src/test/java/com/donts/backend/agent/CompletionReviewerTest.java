package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.completion.CompletionReviewer;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelProperties;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class CompletionReviewerTest {
  @Test
  void reasoningHasRoomBeforeJsonAndDoesNotBecomeReviewTextForResearchOrWrites() {
    for (String kind : List.of("research", "edit", "collect", "action")) {
      var tasks = mock(TaskStore.class);
      var approvals = mock(ApprovalService.class);
      var materials = mock(KnowledgeMaterials.class);
      var lease =
          ExecutionLease.builder()
              .taskId("task")
              .ownerId("owner")
              .conversationId("conversation")
              .kind(TaskKind.fromCode(kind))
              .policy(
                  ExecutionPolicySnapshot.builder()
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
              .goal("目标")
              .build();
      var task = TaskView.builder().id("task").plan("核对材料").proposals(List.of()).build();
      when(tasks.snapshot("owner", "conversation"))
          .thenReturn(new ConversationSnapshot(null, List.of(task), 0));
      when(tasks.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(600000, 128));
      var properties = new AgentModelProperties();
      var reservations = new AtomicInteger();
      Model provider =
          new Model() {
            public String getModelName() {
              return "reasoning";
            }

            public Flux<ChatResponse> stream(
                List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
              assertThat(tools).isEmpty();
              assertThat(options.getReasoningEffort()).isNull();
              if (kind.equals("edit")) {
                Map<?, ?> data = JsonUtils.fromJson(messages.getLast().getTextContent(), Map.class);
                assertThat((List<?>) data.get("documentReads")).hasSize(1);
                assertThat(data.toString()).contains("已读取的修订2正文");
              }
              String prompt = messages.getFirst().getTextContent();
              if (!kind.equals("research")) {
                assertThat(prompt)
                    .contains(
                        "写入依据是已批准变更与正式回执",
                        "无需逐字复述",
                        "不包含完整工具执行轨迹",
                        "不代表执行时没有实际读取",
                        "documentReads");
                assertThat(prompt).doesNotContain("grounded是否基于实际材料且引用明确");
              }
              if (kind.equals("collect")) {
                assertThat(prompt).contains("收集完成自检", "未发布纯文字条目");
                assertThat(prompt).doesNotContain("文章修改完成自检");
              }
              var thinking =
                  ChatResponse.builder()
                      .content(List.of(ThinkingBlock.builder().thinking("不能当成JSON或用户回答").build()))
                      .build();
              if (options.getMaxTokens() < 4096)
                return Flux.just(
                    thinking,
                    ChatResponse.builder().content(List.of()).finishReason("length").build());
              return Flux.just(
                  thinking,
                  ChatResponse.builder()
                      .content(
                          List.of(
                              TextBlock.builder()
                                  .text("{\"covered\":true,\"grounded\":true,")
                                  .build()))
                      .build(),
                  ChatResponse.builder()
                      .content(
                          List.of(
                              TextBlock.builder()
                                  .text("\"limitations\":true,\"missing\":[]}")
                                  .build()))
                      .finishReason("stop")
                      .build());
            }
          };
      doAnswer(ignored -> reservations.incrementAndGet())
          .when(tasks)
          .reserveModel(eq(lease), anyString(), eq(8192));
      var reviewer =
          new CompletionReviewer(
              tasks,
              approvals,
              materials,
              Schedulers.immediate(),
              properties,
              new com.donts.backend.agent.infrastructure.engine.completion
                  .DocumentReadEvidenceReader(),
              mock(com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
      assertThat(
              reviewer
                  .review(
                      provider,
                      lease,
                      "有依据的回答",
                      () -> true,
                      kind.equals("edit")
                          ? List.of(
                              Msg.builder()
                                  .role(MsgRole.TOOL)
                                  .content(
                                      ToolResultBlock.text(
                                              "{\"id\":\"document\",\"revision\":2,\"content\":\"已读取的修订2正文\"}")
                                          .withIdAndName("read", "read_document_structure")
                                          .withState(ToolResultState.SUCCESS))
                                  .build())
                          : List.of())
                  .passed())
          .isTrue();
      assertThat(reservations).hasValue(1);
      if (kind.equals("research")) verify(materials).evidence(lease);
      else verify(approvals).evidence(lease);
    }
  }

  @Test
  void officialReviewUsageRemainsReservedWhileTrustedModelCanSettle() {
    var tasks = mock(TaskStore.class);
    var approvals = mock(ApprovalService.class);
    var materials = mock(KnowledgeMaterials.class);
    var policy = mock(ExecutionPolicySnapshot.class);
    when(policy.initialOptions())
        .thenReturn(
            new com.donts.backend.agent.application.model.dto.ModelExecutionOptions(
                null, 16384, 180));
    var lease =
        ExecutionLease.builder()
            .taskId("task")
            .ownerId("owner")
            .conversationId("conversation")
            .kind(TaskKind.RESEARCH)
            .goal("目标")
            .policy(policy)
            .build();
    var task = TaskView.builder().id("task").plan("plan").proposals(List.of()).build();
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(new ConversationSnapshot(null, List.of(task), 0));
    when(tasks.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(600000, 128));
    var properties = new AgentModelProperties();
    var reviewer =
        new CompletionReviewer(
            tasks,
            approvals,
            materials,
            Schedulers.immediate(),
            properties,
            new com.donts.backend.agent.infrastructure.engine.completion
                .DocumentReadEvidenceReader(),
            mock(com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
    var usage = ChatUsage.builder().inputTokens(31).outputTokens(17).cachedTokens(5).build();
    var response =
        ChatResponse.builder()
            .usage(usage)
            .content(
                List.of(
                    TextBlock.builder()
                        .text(
                            "{\"covered\":true,\"grounded\":true,\"limitations\":true,\"missing\":[]}")
                        .build()))
            .finishReason("stop")
            .build();
    var official =
        mock(io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel.class);
    when(official.stream(anyList(), anyList(), any())).thenReturn(Flux.just(response));
    reviewer.review(official, lease, "答案", () -> true, List.of());
    verify(tasks).reserveModel(eq(lease), anyString(), eq(8192));
    verify(tasks, never()).settleModel(any(), anyString(), anyInt(), anyInt(), anyInt());
    var trusted = mock(Model.class);
    when(trusted.stream(anyList(), anyList(), any())).thenReturn(Flux.just(response));
    reviewer.review(trusted, lease, "答案", () -> true, List.of());
    verify(tasks).settleModel(eq(lease), anyString(), eq(31), eq(17), eq(5));
  }
}
