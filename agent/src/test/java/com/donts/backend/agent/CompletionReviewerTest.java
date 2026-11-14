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
import com.donts.backend.agent.infrastructure.engine.model.MeteredModel;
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
              .goal("目标")
              .build();
      var task = TaskView.builder().id("task").plan("核对材料").proposals(List.of()).build();
      when(tasks.snapshot("owner", "conversation"))
          .thenReturn(new ConversationSnapshot(null, List.of(task), 0));
      var properties = new AgentModelProperties();
      properties.setCompletionReasoningEffort("none");
      var reservations = new AtomicInteger();
      Model provider =
          new Model() {
            public String getModelName() {
              return "reasoning";
            }

            public Flux<ChatResponse> stream(
                List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
              assertThat(tools).isEmpty();
              assertThat(options.getReasoningEffort()).isEqualTo("none");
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
      Model metered =
          new MeteredModel(
              provider, reservations::incrementAndGet, () -> true, Schedulers.immediate());
      var reviewer =
          new CompletionReviewer(
              tasks,
              approvals,
              materials,
              Schedulers.immediate(),
              properties,
              new com.donts.backend.agent.infrastructure.engine.completion
                  .DocumentReadEvidenceReader());
      assertThat(
              reviewer
                  .review(
                      metered,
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
}
