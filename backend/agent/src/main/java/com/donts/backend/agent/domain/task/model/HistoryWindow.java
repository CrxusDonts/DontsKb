package com.donts.backend.agent.domain.task.model;

import java.util.ArrayList;
import java.util.List;

/**
 * 选择完整问答，不裁断指令或正文，并公开省略数量。
 *
 * @param exchanges 保留的完整历史问答，按发生顺序排列
 * @param omitted   未纳入窗口的完整历史问答数量
 * @param recap 未进入原文窗口的旧轮次摘要，按发生顺序排列
 */
public record HistoryWindow(
    List<ConversationExchange> exchanges, int omitted, List<ConversationDigest> recap) {
  public HistoryWindow(List<ConversationExchange> exchanges, int omitted) {
    this(exchanges, omitted, List.of());
  }

  public HistoryWindow {
    exchanges = List.copyOf(exchanges);
    recap = recap == null ? List.of() : List.copyOf(recap);
  }

  public static HistoryWindow freeze(List<ConversationExchange> history) {
    // 从最新问答向前选择完整交换；每次保留原文，不截断目标或回答。
    ArrayList<ConversationExchange> selected = new ArrayList<ConversationExchange>();
    int characters = 0;
    for (int i = history.size() - 1; i >= 0; i--) {
      ConversationExchange entry = history.get(i);
      int size =
          (entry.question() == null ? 0 : entry.question().length())
              + (entry.answer() == null ? 0 : entry.answer().length())
              + (entry.reason() == null ? 0 : entry.reason().length());
      if (selected.size() >= 12 || characters + size > 24000) {
        break;
      }
      selected.addFirst(entry);
      characters += size;
    }
    // 公开被省略的轮数，避免模型或用户把有限窗口误认为完整历史。
    return new HistoryWindow(selected, history.size() - selected.size());
  }
}
