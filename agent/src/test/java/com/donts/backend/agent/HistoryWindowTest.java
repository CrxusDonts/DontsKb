package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import java.util.List;
import org.junit.jupiter.api.Test;

class HistoryWindowTest {
  @Test
  void freezesLatestCompleteExchangesInOrderWithoutTruncatingAnyMessage() {
    var exchanges =
        java.util.stream.IntStream.range(0, 6)
            .mapToObj(i -> new ConversationExchange("t" + i, "问题" + i, "回答" + i))
            .toList();
    var frozen = HistoryWindow.freeze(exchanges);
    assertThat(frozen.exchanges())
        .extracting(ConversationExchange::taskId)
        .containsExactly("t2", "t3", "t4", "t5");
    assertThat(frozen.omitted()).isEqualTo(2);
    var oversized =
        HistoryWindow.freeze(List.of(new ConversationExchange("long", "完整指令", "x".repeat(24001))));
    assertThat(oversized.exchanges()).isEmpty();
    assertThat(oversized.omitted()).isOne();
    assertThatThrownBy(() -> frozen.exchanges().clear())
        .isInstanceOf(UnsupportedOperationException.class);
  }
}
