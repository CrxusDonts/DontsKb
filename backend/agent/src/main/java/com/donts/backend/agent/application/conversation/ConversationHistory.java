package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/** 只从持久任务终态、逐项交付事实与真实解释形成不可变历史窗口。 */
public final class ConversationHistory {
  /** 允许进入历史上下文窗口的终态任务状态集合。 */
  private static final Set<String> TERMINAL_STATUSES = Set.of("completed", "blocked", "cancelled");

  private ConversationHistory() {}

  /**
   * 从会话既有任务视图提取已完成/受阻/取消的问答轮次并冻结为有界历史窗口。
   *
   * @param tasks 会话任务列表
   * @return 不可变历史窗口
   */
  public static HistoryWindow freeze(List<TaskView> tasks) {
    // 1. 仅纳入终态且目标非空的任务，避免把未确认流式半成品带入后续轮次。
    List<ConversationExchange> exchanges =
        tasks.stream()
            .filter(task -> TERMINAL_STATUSES.contains(task.status()))
            .filter(task -> task.goal() != null)
            .map(
                task ->
                    new ConversationExchange(
                        task.id(), task.goal(), explanation(task), task.status(), task.blocker()))
            .toList();
    // 2. 由领域历史窗口按轮数与字符预算做裁剪和省略计数。
    return HistoryWindow.freeze(exchanges);
  }

  private static String explanation(TaskView task) {
    // 优先使用经核验的权威回答，其次回退到已交付项摘要或当前保留文本。
    if (task.answer() != null && !task.answer().isBlank()) {
      return task.answer();
    }
    if (task.deliveries() != null && !task.deliveries().isEmpty()) {
      String delivered =
          task.deliveries().stream()
              .filter(DeliveryItem::isDelivered)
              .map(DeliveryItem::label)
              .collect(Collectors.joining("、"));
      if (!delivered.isBlank()) {
        return "已交付：" + delivered;
      }
    }
    return task.currentText() == null || task.currentText().isBlank() ? null : task.currentText();
  }
}
