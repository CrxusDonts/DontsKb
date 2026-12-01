package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.conversation.ConversationHistory;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskRef;
import java.util.List;
import org.junit.jupiter.api.Test;

class HistoryWindowTest {
  @Test
  void preservesForkMessageRolesAndOrderWithinTheSameHistoryBudget() {
    var prefix =
        List.of(
            historyMessage("assistant", "独立的进度说明"),
            historyMessage("user", "早期问题"),
            historyMessage("assistant", "早期回答"),
            historyMessage("assistant", "补充回答"),
            historyMessage("user", "最后一个问题"));
    var task =
        TaskView.builder().id("local").goal("分支问题").answer("分支回答").status("completed").build();
    var frozen = ConversationHistory.freeze(prefix, List.of(task));
    assertThat(frozen.exchanges())
        .extracting(ConversationExchange::question)
        .containsExactly(null, "早期问题", null, "最后一个问题", "分支问题");
    assertThat(frozen.exchanges())
        .extracting(ConversationExchange::answer)
        .containsExactly("独立的进度说明", "早期回答", "补充回答", null, "分支回答");
    assertThat(frozen.exchanges())
        .extracting(ConversationExchange::taskId)
        .containsExactly(null, null, null, null, "local");
    var longPrefix = java.util.Collections.nCopies(13, historyMessage("user", "历史"));
    var limited = ConversationHistory.freeze(longPrefix, List.of(task));
    assertThat(limited.exchanges()).hasSize(12);
    assertThat(limited.omitted()).isEqualTo(2);
    assertThat(limited.recap()).isEmpty();
  }

  private static ConversationMessageView historyMessage(String role, String content) {
    return ConversationMessageView.builder()
        .kind("fork_history")
        .role(role)
        .content(content)
        .build();
  }

  @Test
  void keepsUpToTwelveWholeTurnsAndReportsTheRemainder() {
    var history =
        java.util.stream.IntStream.range(0, 14)
            .mapToObj(i -> new ConversationExchange("t" + i, "q" + i, "a" + i))
            .toList();
    var frozen = HistoryWindow.freeze(history);
    assertThat(frozen.exchanges()).hasSize(12);
    assertThat(frozen.exchanges().getFirst().taskId()).isEqualTo("t2");
    assertThat(frozen.omitted()).isEqualTo(2);
  }

  @Test
  void freezesLatestCompleteExchangesInOrderWithoutTruncatingAnyMessage() {
    var exchanges =
        java.util.stream.IntStream.range(0, 6)
            .mapToObj(i -> new ConversationExchange("t" + i, "问题" + i, "回答" + i))
            .toList();
    var frozen = HistoryWindow.freeze(exchanges);
    assertThat(frozen.exchanges())
        .extracting(ConversationExchange::taskId)
        .containsExactly("t0", "t1", "t2", "t3", "t4", "t5");
    assertThat(frozen.omitted()).isZero();
    var oversized =
        HistoryWindow.freeze(List.of(new ConversationExchange("long", "完整指令", "x".repeat(24001))));
    assertThat(oversized.exchanges()).isEmpty();
    assertThat(oversized.omitted()).isOne();
    assertThatThrownBy(() -> frozen.exchanges().clear())
        .isInstanceOf(UnsupportedOperationException.class);
  }

  @Test
  void oversizedPrefixBecomesBoundedFactsAndRecentMessagesStayVerbatim() {
    String clippedGoal = "旧任务 " + "😀".repeat(180);
    String largeAnswer = "不进入摘要的全文".repeat(4000);
    var completed =
        TaskView.builder()
            .id("old")
            .goalRevision(4)
            .status("completed")
            .goal(clippedGoal)
            .answer(largeAnswer)
            .deliveries(
                List.of(
                    DeliveryItem.builder()
                        .deliveryId("d1")
                        .kind("output")
                        .status("delivered")
                        .label("周报图表")
                        .build(),
                    DeliveryItem.builder()
                        .deliveryId("d2")
                        .kind("output")
                        .status("pending")
                        .label("尚未交付")
                        .build()))
            .build();
    var latest =
        TaskView.builder()
            .id("recent")
            .goalRevision(1)
            .status("completed")
            .goal("近期原句")
            .answer("近期完整回答")
            .build();
    var window = ConversationHistory.freeze(List.of(completed, latest));

    assertThat(window.exchanges())
        .containsExactly(new ConversationExchange("recent", "近期原句", "近期完整回答"));
    assertThat(window.omitted()).isOne();
    assertThat(window.recap())
        .singleElement()
        .satisfies(
            entry -> {
              assertThat(entry.ref()).isEqualTo(new TaskRef("old", 4));
              assertThat(entry.status()).isEqualTo("completed");
              assertThat(entry.goalExcerpt())
                  .startsWith("旧任务 ")
                  .endsWith("…")
                  .doesNotContain(largeAnswer);
              assertThat(entry.goalExcerpt().codePointCount(0, entry.goalExcerpt().length()))
                  .isLessThanOrEqualTo(120);
              assertThat(entry.deliveredLabels()).containsExactly("周报图表");
            });
  }

  @Test
  void boundsTheRecapAndUsesAContiguousRecentWindow() {
    var earlier =
        java.util.stream.IntStream.range(0, 16)
            .mapToObj(i -> TaskView.builder().id("t" + i).goal("目标" + i).status("blocked").build())
            .collect(java.util.stream.Collectors.toCollection(java.util.ArrayList::new));
    earlier.add(
        TaskView.builder()
            .id("long")
            .goal("过长一轮")
            .answer("x".repeat(24000))
            .status("completed")
            .build());
    earlier.add(TaskView.builder().id("recent").goal("最近原话").status("completed").build());
    earlier.add(TaskView.builder().id("running").goal("未完成").status("running").build());

    var window = ConversationHistory.freeze(earlier);
    assertThat(window.exchanges())
        .extracting(ConversationExchange::taskId)
        .containsExactly("recent");
    assertThat(window.omitted()).isEqualTo(17);
    assertThat(window.recap())
        .hasSize(10)
        .extracting(entry -> entry.ref().taskId())
        .containsExactly("t7", "t8", "t9", "t10", "t11", "t12", "t13", "t14", "t15", "long");
  }
}
