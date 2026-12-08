package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.dto.CompactableHistory;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionRecord;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.ConversationDigest;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskRef;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/** 只从持久任务终态、逐项交付事实、真实解释与会话压缩边界形成不可变历史窗口。 */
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
    return freeze(List.of(), tasks, null);
  }

  /**
   * 将分支继承的对话文字与本会话自己的终态任务放在同一个历史窗口中。
   *
   * @param prefix 按显示顺序冻结的用户、助手与系统分支历史消息
   * @param tasks 本会话的任务
   * @return 可供本轮模型使用的上下文
   */
  public static HistoryWindow freeze(List<ConversationMessageView> prefix, List<TaskView> tasks) {
    return freeze(prefix, tasks, null);
  }

  /**
   * 以最近一次会话压缩锚点（或分支继承的压缩摘要边界）为界，将锚点及之前历史收敛为
   * {@link HistoryWindow#compactionSummary()}，仅对锚点之后的新轮次应用 12 轮 / 24,000 字符窗口。
   *
   * @param prefix 按显示顺序冻结的分支历史消息列表
   * @param tasks 本会话的任务列表
   * @param latestCompaction 本会话最近一次持久化压缩记录，无压缩时为 null
   * @return 可供本轮模型使用的不可变历史窗口
   */
  public static HistoryWindow freeze(
      List<ConversationMessageView> prefix,
      List<TaskView> tasks,
      ConversationCompactionRecord latestCompaction) {
    // 1. 仅纳入终态且目标非空的任务，并按最近压缩锚点（或分支继承摘要）截断历史边界。
    HistorySlice slice = sliceAfterCompaction(prefix, tasks, latestCompaction);
    List<ConversationExchange> exchanges = buildExchanges(slice.prefix(), slice.tasks());
    int inheritedTurns = exchanges.size() - slice.tasks().size();

    // 2. 仅对锚点之后的对话轮次应用近期原文窗口，紧接原文窗口之前的旧任务压缩为稀疏事实。
    HistoryWindow raw = HistoryWindow.freeze(exchanges);
    int omittedTasks = Math.max(0, raw.omitted() - inheritedTurns);
    List<ConversationDigest> recap =
        slice.tasks().subList(Math.max(0, omittedTasks - MAX_RECAP_TURNS), omittedTasks).stream()
            .map(ConversationHistory::digest)
            .toList();
    return new HistoryWindow(raw.exchanges(), raw.omitted(), recap, slice.compactionSummary());
  }

  /**
   * 为手动会话级压缩收集自上次压缩锚点（或分支继承摘要）之后的新增可压缩对话切片。
   *
   * @param prefix 分支继承历史消息列表
   * @param tasks 当前会话全部任务列表
   * @param latestCompaction 当前会话最近一次压缩记录，可为 null
   * @return 待压缩历史切片（无新增轮次时 {@code exchanges} 为空）
   */
  public static CompactableHistory collectForCompaction(
      List<ConversationMessageView> prefix,
      List<TaskView> tasks,
      ConversationCompactionRecord latestCompaction) {
    List<TaskView> allTerminal = terminalTasks(tasks);
    String latestTerminalId = allTerminal.isEmpty() ? null : allTerminal.getLast().id();
    HistorySlice slice = sliceAfterCompaction(prefix, tasks, latestCompaction);
    List<ConversationExchange> exchanges = buildExchanges(slice.prefix(), slice.tasks());
    String anchorTaskId = null;
    Instant anchorCreatedAt = null;
    if (!slice.tasks().isEmpty()) {
      TaskView anchor = slice.tasks().getLast();
      anchorTaskId = anchor.id();
      anchorCreatedAt = anchor.createdAt() == null ? Instant.now() : anchor.createdAt();
    } else if (!slice.prefix().isEmpty()) {
      ConversationMessageView lastPrefix = slice.prefix().getLast();
      anchorCreatedAt = lastPrefix.createdAt() == null ? Instant.now() : lastPrefix.createdAt();
    }
    return new CompactableHistory(
        slice.compactionSummary(), exchanges, anchorTaskId, anchorCreatedAt, latestTerminalId);
  }

  private static HistorySlice sliceAfterCompaction(
      List<ConversationMessageView> prefix,
      List<TaskView> tasks,
      ConversationCompactionRecord latestCompaction) {
    List<ConversationMessageView> safePrefix = prefix == null ? List.of() : prefix;
    List<TaskView> terminal = terminalTasks(tasks);
    if (latestCompaction != null) {
      List<TaskView> afterAnchor = tasksAfterAnchor(terminal, latestCompaction);
      return new HistorySlice(latestCompaction.summaryText(), List.of(), afterAnchor);
    }
    int inheritedBoundary = lastCompactionIndex(safePrefix);
    if (inheritedBoundary >= 0) {
      String inheritedSummary = safePrefix.get(inheritedBoundary).content();
      List<ConversationMessageView> afterPrefix =
          safePrefix.subList(inheritedBoundary + 1, safePrefix.size());
      return new HistorySlice(inheritedSummary, afterPrefix, terminal);
    }
    return new HistorySlice(null, safePrefix, terminal);
  }

  private static List<TaskView> terminalTasks(List<TaskView> tasks) {
    if (tasks == null || tasks.isEmpty()) {
      return List.of();
    }
    return tasks.stream()
        .filter(task -> task.supersededByTaskId() == null)
        .filter(task -> task.queueDisposition() == null)
        .filter(task -> TERMINAL_STATUSES.contains(task.status()))
        .filter(task -> task.goal() != null)
        .toList();
  }

  private static List<TaskView> tasksAfterAnchor(
      List<TaskView> terminal, ConversationCompactionRecord latestCompaction) {
    if (terminal.isEmpty()) {
      return List.of();
    }
    String anchorTaskId = latestCompaction.anchorTaskId();
    if (anchorTaskId == null) {
      return terminal;
    }
    for (int i = 0; i < terminal.size(); i++) {
      if (anchorTaskId.equals(terminal.get(i).id())) {
        return terminal.subList(i + 1, terminal.size());
      }
    }
    Instant anchorCreatedAt = latestCompaction.anchorCreatedAt();
    if (anchorCreatedAt == null) {
      return List.of();
    }
    return terminal.stream()
        .filter(task -> task.createdAt() != null && task.createdAt().isAfter(anchorCreatedAt))
        .toList();
  }

  private static int lastCompactionIndex(List<ConversationMessageView> prefix) {
    for (int i = prefix.size() - 1; i >= 0; i--) {
      if (ConversationMessageKind.COMPACTION_SUMMARY.getCode().equals(prefix.get(i).kind())) {
        return i;
      }
    }
    return -1;
  }

  private static List<ConversationExchange> buildExchanges(
      List<ConversationMessageView> prefix, List<TaskView> terminal) {
    List<ConversationExchange> exchanges = inheritedExchanges(prefix);
    for (TaskView task : terminal) {
      exchanges.add(
          new ConversationExchange(
              task.id(), task.goal(), explanation(task), task.status(), task.blocker()));
    }
    return exchanges;
  }

  private static List<ConversationExchange> inheritedExchanges(
      List<ConversationMessageView> prefix) {
    List<ConversationExchange> turns = new ArrayList<>();
    String question = null;
    for (ConversationMessageView message : prefix) {
      if (ConversationMessageKind.COMPACTION_SUMMARY.getCode().equals(message.kind())) {
        continue;
      }
      boolean scheduled =
          ConversationMessageRole.SYSTEM.getCode().equals(message.role())
              && ConversationMessageKind.FORK_HISTORY.getCode().equals(message.kind());
      if (scheduled || ConversationMessageRole.USER.getCode().equals(message.role())) {
        if (question != null) {
          turns.add(ConversationExchange.inherited(question, null));
        }
        question = scheduled ? "定时任务：" + message.content() : message.content();
      } else if (ConversationMessageRole.ASSISTANT.getCode().equals(message.role())) {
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

  /**
   * 按最近压缩锚点切分后的历史前缀与终态任务列表。
   *
   * @param compactionSummary 生效的压缩摘要正文，未压缩时为 null
   * @param prefix 压缩点之后的分支历史消息列表
   * @param tasks 压缩点之后的终态任务列表
   */
  private record HistorySlice(
      String compactionSummary, List<ConversationMessageView> prefix, List<TaskView> tasks) {}
}
