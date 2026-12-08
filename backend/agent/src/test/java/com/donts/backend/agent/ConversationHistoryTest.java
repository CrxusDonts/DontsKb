package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.conversation.ConversationHistory;
import com.donts.backend.agent.application.task.dto.TaskView;
import java.util.List;
import org.junit.jupiter.api.Test;

class ConversationHistoryTest {
  @Test
  void freezesOnlyTerminalActualExplanationsAndNeverInventsMissingReasons() {
    var done = TaskView.builder().id("done").goal("问题").status("completed").answer("答案").build();
    var blocked =
        TaskView.builder()
            .id("blocked")
            .goal("修改")
            .status("blocked")
            .answer("未能完成")
            .blocker("document_candidate_pending")
            .build();
    var cancelled = TaskView.builder().id("cancelled").goal("取消").status("cancelled").build();
    var pending =
        TaskView.builder().id("pending").goal("等待").status("waiting_confirmation").build();
    var result = ConversationHistory.freeze(List.of(done, blocked, cancelled, pending));
    assertThat(result.exchanges()).hasSize(3);
    assertThat(result.exchanges().get(1).answer()).isEqualTo("未能完成");
    assertThat(result.exchanges().get(1).status()).isEqualTo("blocked");
    assertThat(result.exchanges().get(2).answer()).isNull();
    assertThat(result.exchanges().get(2).reason()).isNull();
  }

  @Test
  void preservesAnActualInterruptedExplanationWithoutInventingOne() {
    var cancelled =
        TaskView.builder()
            .id("cancelled")
            .goal("中止")
            .status("cancelled")
            .currentText("已经读取但未保存")
            .build();
    var noOutput =
        TaskView.builder().id("empty").goal("无输出").status("blocked").currentText("").build();
    var result = ConversationHistory.freeze(List.of(cancelled, noOutput));
    assertThat(result.exchanges().getFirst().answer()).isEqualTo("已经读取但未保存");
    assertThat(result.exchanges().getLast().answer()).isNull();
  }

  @Test
  void excludesSupersededAndDisposedTasksFromFreezeAndCompaction() {
    var kept = TaskView.builder().id("t-1").goal("第一轮").status("completed").answer("回答一").build();
    var superseded =
        TaskView.builder()
            .id("t-2")
            .goal("被替换的旧问题")
            .status("completed")
            .answer("旧回答")
            .supersededByTaskId("t-3")
            .build();
    var removedQueued =
        TaskView.builder()
            .id("t-removed")
            .goal("已撤回排队")
            .status("cancelled")
            .queueDisposition("removed")
            .build();
    var replacement =
        TaskView.builder().id("t-3").goal("修改后的问题").status("completed").answer("新回答").build();

    var frozen = ConversationHistory.freeze(List.of(kept, superseded, removedQueued, replacement));
    assertThat(frozen.exchanges())
        .extracting(exchange -> exchange.question())
        .containsExactly("第一轮", "修改后的问题");

    var compactable =
        ConversationHistory.collectForCompaction(
            List.of(), List.of(kept, superseded, removedQueued, replacement), null);
    assertThat(compactable.exchanges())
        .extracting(exchange -> exchange.question())
        .containsExactly("第一轮", "修改后的问题");
    assertThat(compactable.anchorTaskId()).isEqualTo("t-3");
  }
}
