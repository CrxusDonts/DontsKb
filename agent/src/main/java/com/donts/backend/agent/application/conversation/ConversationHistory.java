package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import java.util.List;
import java.util.Set;

/** 只从持久任务终态和真实解释形成完整历史。 */
public final class ConversationHistory {
  private ConversationHistory() {}

  public static HistoryWindow freeze(List<TaskView> tasks) {
    List<ConversationExchange> exchanges =
        tasks.stream()
            .filter(task -> Set.of("completed", "blocked", "cancelled").contains(task.status()))
            .filter(task -> task.goal() != null)
            .map(
                task ->
                    new ConversationExchange(
                        task.id(),
                        task.goal(),
                        explanation(task),
                        task.status(),
                        task.outcome() != null && task.outcome().blocker() != null
                            ? task.outcome().blocker()
                            : task.blocker()))
            .toList();
    return HistoryWindow.freeze(exchanges);
  }

  private static String explanation(TaskView task) {
    if (task.outcome() != null && task.outcome().answer() != null) {
      return task.outcome().answer();
    }
    if (task.answer() != null) {
      return task.answer();
    }
    return task.currentText() == null || task.currentText().isBlank() ? null : task.currentText();
  }
}
