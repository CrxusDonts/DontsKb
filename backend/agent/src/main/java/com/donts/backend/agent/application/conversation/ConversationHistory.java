package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.ConversationDigest;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskRef;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/** 只从持久任务终态、逐项交付事实与真实解释形成不可变历史窗口。 */
public final class ConversationHistory {
  /** 允许进入历史上下文窗口的终态任务状态集合。 */
  private static final Set<String> TERMINAL_STATUSES = Set.of("completed", "blocked", "cancelled");

  /** 旧轮摘要最多覆盖距离原文窗口最近的十个任务。 */
  private static final int MAX_RECAP_TURNS = 10;

  /** 目标摘要最多保留的 Unicode 码点数。 */
  private static final int MAX_GOAL_EXCERPT = 120;

  /** 阻塞说明最多保留的 Unicode 码点数。 */
  private static final int MAX_REASON_EXCERPT = 64;

  /** 单个任务最多显示的已确认交付项数。 */
  private static final int MAX_DELIVERIES = 3;

  /** 每项交付名称最多显示的 Unicode 码点数。 */
  private static final int MAX_DELIVERY_LABEL = 48;

  private ConversationHistory() {}

  /**
   * 从会话既有任务视图提取已完成/受阻/取消的问答轮次并冻结为有界历史窗口。
   *
   * @param tasks 会话任务列表
   * @return 不可变历史窗口
   */
  public static HistoryWindow freeze(List<TaskView> tasks) {
    return freeze(List.of(), tasks);
  }

  /**
   * 将分支继承的对话文字与本会话自己的终态任务放在同一个历史窗口中。
   *
   * @param prefix 按显示顺序冻结的用户和助手消息
   * @param tasks 本会话的任务
   * @return 可供本轮模型使用的上下文
   */
  public static HistoryWindow freeze(List<ConversationMessageView> prefix, List<TaskView> tasks) {
    // 1. 仅纳入终态且目标非空的任务，避免把未确认流式半成品带入后续轮次。
    List<TaskView> terminal =
        tasks.stream()
            .filter(task -> TERMINAL_STATUSES.contains(task.status()))
            .filter(task -> task.goal() != null)
            .toList();
    List<ConversationExchange> exchanges = inheritedExchanges(prefix);
    int inheritedTurns = exchanges.size();
    for (TaskView task : terminal) {
      exchanges.add(
          new ConversationExchange(
              task.id(), task.goal(), explanation(task), task.status(), task.blocker()));
    }
    // 2. 保留近期完整原文，紧接原文窗口之前的任务压缩为带版本号的稀疏事实。
    HistoryWindow raw = HistoryWindow.freeze(exchanges);
    int omittedTasks = Math.max(0, raw.omitted() - inheritedTurns);
    List<ConversationDigest> recap =
        terminal.subList(Math.max(0, omittedTasks - MAX_RECAP_TURNS), omittedTasks).stream()
            .map(ConversationHistory::digest)
            .toList();
    return new HistoryWindow(raw.exchanges(), raw.omitted(), recap);
  }

  private static List<ConversationExchange> inheritedExchanges(
      List<ConversationMessageView> prefix) {
    List<ConversationExchange> turns = new ArrayList<>();
    String question = null;
    for (ConversationMessageView message : prefix) {
      boolean scheduled = "system".equals(message.role()) && "fork_history".equals(message.kind());
      if (scheduled || "user".equals(message.role())) {
        if (question != null) {
          turns.add(ConversationExchange.inherited(question, null));
        }
        question = scheduled ? "定时任务：" + message.content() : message.content();
      } else if ("assistant".equals(message.role())) {
        turns.add(ConversationExchange.inherited(question, message.content()));
        question = null;
      }
    }
    if (question != null) {
      turns.add(ConversationExchange.inherited(question, null));
    }
    return turns;
  }

  private static ConversationDigest digest(TaskView task) {
    List<String> deliveredLabels =
        task.deliveries() == null
            ? List.of()
            : task.deliveries().stream()
                .filter(DeliveryItem::isDelivered)
                .limit(MAX_DELIVERIES)
                .map(delivery -> excerpt(delivery.label(), MAX_DELIVERY_LABEL))
                .toList();
    TaskRef source = new TaskRef(task.id(), Math.max(1, task.goalRevision()));
    return new ConversationDigest(
        source,
        excerpt(task.goal(), MAX_GOAL_EXCERPT),
        task.status(),
        excerpt(task.blocker(), MAX_REASON_EXCERPT),
        deliveredLabels);
  }

  private static String excerpt(String text, int maximum) {
    if (text == null || text.codePointCount(0, text.length()) <= maximum) {
      return text;
    }
    return text.substring(0, text.offsetByCodePoints(0, maximum - 1)) + "…";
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
