package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.dto.CompactableHistory;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionRecord;
import com.donts.backend.agent.application.conversation.dto.ConversationContextBreakdown;
import com.donts.backend.agent.application.conversation.dto.ConversationContextUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationLastCompactionView;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.ConversationPromptCacheUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemKind;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.model.ModelContextWindowPolicy;
import com.donts.backend.agent.application.model.ModelContextWindowPolicy.ResolvedWindow;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.task.dto.ExecutionUsageView;
import com.donts.backend.agent.application.task.dto.StreamMessagePage;
import com.donts.backend.agent.application.task.dto.StreamMessageView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.ConversationDigest;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * 纯应用层会话上下文占用与可压缩状态计算器。
 *
 * <p>零框架与 SDK 依赖：基于同一份快照、最近一次持久化压缩记录与生效模型配置，以服务端权威口径统一输出
 * 上下文窗口分母、L2 触发线、分项 token 拆解（支持单轮实测 exact 与多轮/空闲估算 estimated）以及手动压缩可用性。
 */
public final class ConversationContextUsageCalculator {
  /** 系统提示词与标准内置工具定义的常驻基准 token 占用。 */
  public static final int SYSTEM_AND_TOOLS_TOKENS = 2_800;

  /** 计量模式编码：来自单次模型尝试的真实服务端上报输入 token。 */
  public static final String MODE_EXACT = "exact";

  /** 计量模式编码：按 UTF-8 / CJK 混合文本规则估算。 */
  public static final String MODE_ESTIMATED = "estimated";

  /** 不可压缩原因：存在活动任务（运行、排队、停止中或待确认）。 */
  public static final String REASON_ACTIVE_TASK = "当前有任务运行、排队或等待确认，完成后可压缩上下文";

  /** 不可压缩原因：上次压缩后尚无新的终态对话轮次。 */
  public static final String REASON_NO_NEW_TURNS = "距上次压缩后暂无新的已完成对话";

  /** 不可压缩原因：当前会话尚无任何可压缩的终态对话历史。 */
  public static final String REASON_NO_HISTORY = "当前暂无可压缩的对话历史";

  /** 每条会话工作引用摘要的结构化字段固定开销（tokens）。 */
  private static final int REFERENCE_OVERHEAD_TOKENS = 24;

  /** 每条活动任务材料元数据的结构化字段固定开销（tokens）。 */
  private static final int MATERIAL_META_OVERHEAD_TOKENS = 20;

  /** 每条工具执行记录在估算模式下的结构化调用与返回封装固定开销（tokens）。 */
  private static final int TOOL_EXECUTION_OVERHEAD_TOKENS = 40;

  /** ASCII / 拉丁字符的近似字符/token 换算比例。 */
  private static final double ASCII_CHARS_PER_TOKEN = 4.0;

  /** 非 ASCII / CJK 码点的近似码点/token 换算比例。 */
  private static final double NON_ASCII_CHARS_PER_TOKEN = 1.5;

  /** 仅已知字符数（无原始文本）时的中英混合字符/token 换算比例。 */
  private static final double MIXED_CHARS_PER_TOKEN = 2.5;

  /** 视为活动任务（禁止并发压缩且参与在途占用计算）的任务状态集合。 */
  private static final Set<String> ACTIVE_TASK_STATUSES =
      Set.of(
          TaskStatus.QUEUED.getCode(),
          TaskStatus.RUNNING.getCode(),
          TaskStatus.STOPPING.getCode(),
          TaskStatus.WAITING_CONFIRMATION.getCode());

  private ConversationContextUsageCalculator() {}

  /**
   * 按服务端权威口径计算指定会话快照的上下文窗口占用与可压缩状态。
   *
   * @param snapshot 会话一致性快照
   * @param latestCompaction 当前会话最近一次持久化压缩记录，未压缩过时为 null
   * @param activeProfile 当前会话或账号默认生效的模型配置，未配置时为 null
   * @return 不可变的上下文占用遥测视图
   */
  public static ConversationContextUsage calculate(
      ConversationSnapshot snapshot,
      ConversationCompactionRecord latestCompaction,
      ModelProfileView activeProfile) {
    return calculate(snapshot, latestCompaction, activeProfile, List.of());
  }

  /**
   * 按服务端权威口径计算指定会话快照的上下文窗口占用与可压缩状态，支持纳入活动任务近期工具轨迹估算。
   *
   * @param snapshot 会话一致性快照
   * @param latestCompaction 当前会话最近一次持久化压缩记录，未压缩过时为 null
   * @param activeProfile 当前会话或账号默认生效的模型配置，未配置时为 null
   * @param activeTaskItems 活动任务近期执行轨迹列表（用于估算模式纳入工具调用开销），可为空
   * @return 不可变的上下文占用遥测视图
   */
  public static ConversationContextUsage calculate(
      ConversationSnapshot snapshot,
      ConversationCompactionRecord latestCompaction,
      ModelProfileView activeProfile,
      List<ExecutionItem> activeTaskItems) {
    return calculate(snapshot, latestCompaction, activeProfile, activeTaskItems, null);
  }

  /**
   * 按服务端权威口径计算指定会话快照的上下文窗口占用、可压缩状态与真实 Prompt 缓存命中统计。
   *
   * @param snapshot 会话一致性快照
   * @param latestCompaction 当前会话最近一次持久化压缩记录，未压缩过时为 null
   * @param activeProfile 当前会话或账号默认生效的模型配置，未配置时为 null
   * @param activeTaskItems 活动任务近期执行轨迹列表（用于估算模式纳入工具调用开销），可为空
   * @param promptCache 会话已结算模型请求的真实 Prompt 缓存命中统计，无有效请求时为 null
   * @return 不可变的上下文占用遥测视图
   */
  public static ConversationContextUsage calculate(
      ConversationSnapshot snapshot,
      ConversationCompactionRecord latestCompaction,
      ModelProfileView activeProfile,
      List<ExecutionItem> activeTaskItems,
      ConversationPromptCacheUsage promptCache) {
    List<ConversationMessageView> messages = snapshot == null ? List.of() : snapshot.messages();
    List<TaskView> tasks = snapshot == null ? List.of() : snapshot.tasks();
    List<WorkRefSummary> references = snapshot == null ? List.of() : snapshot.references();

    String modelName = normalizeModelName(activeProfile);
    ModelExecutionOptions options =
        activeProfile == null || activeProfile.options() == null
            ? ModelExecutionOptions.defaults()
            : activeProfile.options();
    ResolvedWindow windowSpec = ModelContextWindowPolicy.resolveForMeter(modelName, options);

    List<ConversationMessageView> forkHistory = extractForkHistory(messages);
    HistoryWindow historyWindow = ConversationHistory.freeze(forkHistory, tasks, latestCompaction);
    CompactableHistory compactable =
        ConversationHistory.collectForCompaction(forkHistory, tasks, latestCompaction);

    TaskView activeTask = findPrimaryActiveTask(tasks);
    boolean hasActiveTask = activeTask != null;

    int systemAndTools = SYSTEM_AND_TOOLS_TOKENS;
    int compactionSummary = estimateTokens(historyWindow.compactionSummary());
    int history = estimateHistoryTokens(historyWindow);
    int workingSet = estimateWorkingSetTokens(references, activeTask);
    int baseTokens =
        Math.clamp(
            (long) systemAndTools + compactionSummary + history + workingSet, 0, Integer.MAX_VALUE);

    String estimationMode = MODE_ESTIMATED;
    int currentTask = 0;
    int usedTokens;
    ConversationContextBreakdown breakdown;
    Long exactInputRaw = activeTask == null ? null : resolveExactInputTokens(activeTask);
    if (exactInputRaw != null) {
      int exactInput = Math.clamp(exactInputRaw, 0, Integer.MAX_VALUE);
      estimationMode = MODE_EXACT;
      usedTokens = exactInput;
      if (exactInput >= baseTokens) {
        currentTask = exactInput - baseTokens;
        breakdown =
            ConversationContextBreakdown.builder()
                .systemAndTools(systemAndTools)
                .compactionSummary(compactionSummary)
                .history(history)
                .workingSet(workingSet)
                .currentTask(currentTask)
                .build();
      } else {
        breakdown =
            reconcileExactBreakdown(
                exactInput, systemAndTools, compactionSummary, history, workingSet);
      }
    } else {
      if (activeTask != null) {
        currentTask = estimateActiveTaskTokens(activeTask, activeTaskItems);
      }
      usedTokens = Math.clamp((long) baseTokens + currentTask, 0, Integer.MAX_VALUE);
      breakdown =
          ConversationContextBreakdown.builder()
              .systemAndTools(systemAndTools)
              .compactionSummary(compactionSummary)
              .history(history)
              .workingSet(workingSet)
              .currentTask(currentTask)
              .build();
    }

    boolean canCompact;
    String compactDisabledReason;
    if (hasActiveTask) {
      canCompact = false;
      compactDisabledReason = REASON_ACTIVE_TASK;
    } else if (compactable.exchanges().isEmpty()) {
      canCompact = false;
      compactDisabledReason = latestCompaction != null ? REASON_NO_NEW_TURNS : REASON_NO_HISTORY;
    } else {
      canCompact = true;
      compactDisabledReason = null;
    }

    ConversationLastCompactionView lastCompaction = buildLastCompaction(latestCompaction);

    return ConversationContextUsage.builder()
        .usedTokens(usedTokens)
        .meterMaxTokens(windowSpec.meterMaxTokens())
        .hardWindowTokens(windowSpec.hardWindowTokens())
        .triggerTokens(windowSpec.triggerTokens())
        .reservedOutputTokens(windowSpec.reservedOutputTokens())
        .windowSource(windowSpec.windowSource())
        .estimationMode(estimationMode)
        .modelName(modelName)
        .historyTurns(historyWindow.exchanges().size())
        .historyOmitted(historyWindow.omitted())
        .compactableTurns(compactable.exchanges().size())
        .canCompact(canCompact)
        .compactDisabledReason(compactDisabledReason)
        .breakdown(breakdown)
        .lastCompaction(lastCompaction)
        .promptCache(promptCache)
        .build();
  }

  /**
   * 识别快照中需要拉取近期工具执行项参与估算的活动任务标识；已具备实测 exact 输入或无活动任务时返回 null。
   *
   * @param snapshot 会话一致性快照
   * @return 需补拉工具执行项的活动任务标识，无需补拉时返回 null
   */
  public static String activeTaskNeedingEstimatedItems(ConversationSnapshot snapshot) {
    if (snapshot == null) {
      return null;
    }
    TaskView activeTask = findPrimaryActiveTask(snapshot.tasks());
    if (activeTask == null || resolveExactInputTokens(activeTask) != null) {
      return null;
    }
    return activeTask.id();
  }

  private static Long resolveExactInputTokens(TaskView activeTask) {
    ExecutionUsageView usage = activeTask.executionUsage();
    if (usage == null) {
      return null;
    }
    if (usage.latestInputTokens() != null && usage.latestInputTokens() > 0L) {
      return usage.latestInputTokens();
    }
    if (usage.modelAttempts() == 1L && usage.inputTokens() != null && usage.inputTokens() > 0L) {
      return usage.inputTokens();
    }
    return null;
  }

  /**
   * 当真实提供方实测 inputTokens 小于各基础估算项之和时，按比例缩放各基础桶使分项和严格等于 exactInput，
   * 保证 exact 模式下永不出现 usedTokens 大于实测输入或分项和失真的情况。
   */
  private static ConversationContextBreakdown reconcileExactBreakdown(
      int exactInput, int systemAndTools, int compactionSummary, int history, int workingSet) {
    int[] raw = new int[] {systemAndTools, compactionSummary, history, workingSet};
    long baseSum = (long) systemAndTools + compactionSummary + history + workingSet;
    if (baseSum <= 0L || exactInput <= 0) {
      return ConversationContextBreakdown.builder()
          .systemAndTools(0)
          .compactionSummary(0)
          .history(0)
          .workingSet(0)
          .currentTask(0)
          .build();
    }
    int[] scaled = new int[raw.length];
    int assigned = 0;
    int largestIndex = 0;
    for (int i = 0; i < raw.length; i++) {
      scaled[i] = (int) ((raw[i] * (long) exactInput) / baseSum);
      assigned += scaled[i];
      if (raw[i] > raw[largestIndex]) {
        largestIndex = i;
      }
    }
    int remainder = exactInput - assigned;
    scaled[largestIndex] = Math.max(0, scaled[largestIndex] + remainder);
    return ConversationContextBreakdown.builder()
        .systemAndTools(scaled[0])
        .compactionSummary(scaled[1])
        .history(scaled[2])
        .workingSet(scaled[3])
        .currentTask(0)
        .build();
  }

  /**
   * 区分 ASCII 与非 ASCII / CJK 码点的纯文本 token 估算器。
   *
   * @param text 待估算文本，可为空或纯空白
   * @return 估算的 token 数量（空文本返回 0）
   */
  public static int estimateTokens(String text) {
    if (text == null || text.isBlank()) {
      return 0;
    }
    int ascii = 0;
    int nonAscii = 0;
    for (int i = 0; i < text.length(); ) {
      int codePoint = text.codePointAt(i);
      i += Character.charCount(codePoint);
      if (codePoint <= 0x7F) {
        ascii++;
      } else {
        nonAscii++;
      }
    }
    double estimate = (ascii / ASCII_CHARS_PER_TOKEN) + (nonAscii / NON_ASCII_CHARS_PER_TOKEN);
    return Math.max(1, (int) Math.ceil(estimate));
  }

  /**
   * 仅已知字符数时的中英混合文本 token 估算器。
   *
   * @param chars UTF-16 字符数
   * @return 估算的 token 数量（非正数返回 0）
   */
  public static int estimateTokensFromChars(int chars) {
    if (chars <= 0) {
      return 0;
    }
    return Math.max(1, (int) Math.ceil(chars / MIXED_CHARS_PER_TOKEN));
  }

  private static String normalizeModelName(ModelProfileView profile) {
    if (profile == null || profile.modelName() == null || profile.modelName().isBlank()) {
      return null;
    }
    return profile.modelName().strip();
  }

  private static List<ConversationMessageView> extractForkHistory(
      List<ConversationMessageView> messages) {
    if (messages == null || messages.isEmpty()) {
      return List.of();
    }
    String forkKind = ConversationMessageKind.FORK_HISTORY.getCode();
    String compactionKind = ConversationMessageKind.COMPACTION_SUMMARY.getCode();
    List<ConversationMessageView> forkHistory = new ArrayList<>();
    for (ConversationMessageView message : messages) {
      if (message == null) {
        continue;
      }
      String kind = message.kind();
      if (forkKind.equals(kind)
          || (compactionKind.equals(kind) && message.compactionMeta() == null)) {
        forkHistory.add(message);
      }
    }
    return List.copyOf(forkHistory);
  }

  private static TaskView findPrimaryActiveTask(List<TaskView> tasks) {
    if (tasks == null || tasks.isEmpty()) {
      return null;
    }
    String queuedStatus = TaskStatus.QUEUED.getCode();
    TaskView fallbackQueued = null;
    for (int i = tasks.size() - 1; i >= 0; i--) {
      TaskView task = tasks.get(i);
      if (!isActiveTask(task)) {
        continue;
      }
      if (!queuedStatus.equals(task.status())) {
        return task;
      }
      if (fallbackQueued == null) {
        fallbackQueued = task;
      }
    }
    return fallbackQueued;
  }

  private static boolean isActiveTask(TaskView task) {
    return task != null
        && task.supersededByTaskId() == null
        && task.queueDisposition() == null
        && ACTIVE_TASK_STATUSES.contains(task.status());
  }

  private static int estimateHistoryTokens(HistoryWindow window) {
    long total = 0L;
    for (ConversationExchange exchange : window.exchanges()) {
      total += estimateTokens(exchange.question());
      total += estimateTokens(exchange.answer());
      total += estimateTokens(exchange.reason());
    }
    for (ConversationDigest digest : window.recap()) {
      total += estimateTokens(digest.goalExcerpt());
      total += estimateTokens(digest.status());
      total += estimateTokens(digest.reason());
      for (String label : digest.deliveredLabels()) {
        total += estimateTokens(label);
      }
    }
    return Math.clamp(total, 0, Integer.MAX_VALUE);
  }

  private static int estimateWorkingSetTokens(
      List<WorkRefSummary> references, TaskView activeTask) {
    long total = 0L;
    if (references != null) {
      for (WorkRefSummary ref : references) {
        if (ref == null) {
          continue;
        }
        total += REFERENCE_OVERHEAD_TOKENS;
        total += estimateTokens(ref.title());
        total += estimateTokens(ref.versionLabel());
        total += estimateTokens(ref.status());
      }
    }
    if (activeTask != null && activeTask.materials() != null) {
      for (MaterialView material : activeTask.materials()) {
        if (material == null) {
          continue;
        }
        total += MATERIAL_META_OVERHEAD_TOKENS;
        total += estimateTokens(material.title());
        total += estimateTokens(material.externalSource());
      }
    }
    return Math.clamp(total, 0, Integer.MAX_VALUE);
  }

  private static int estimateActiveTaskTokens(TaskView task, List<ExecutionItem> activeTaskItems) {
    long total = 0L;
    total += estimateTokens(task.goal());
    total += estimateTokens(task.currentText());
    total += estimateTokens(task.answer());
    total += estimateTokens(task.plan());
    if (task.materials() != null) {
      for (MaterialView material : task.materials()) {
        if (material != null && material.readCharacters() > 0) {
          total += estimateTokensFromChars(material.readCharacters());
        }
      }
    }
    StreamMessagePage historyPage = task.messageHistory();
    if (historyPage != null && historyPage.items() != null) {
      for (StreamMessageView item : historyPage.items()) {
        if (item != null) {
          total += estimateTokens(item.text());
        }
      }
    }
    if (activeTaskItems != null && !activeTaskItems.isEmpty()) {
      String toolKind = ExecutionItemKind.TOOL.getCode();
      for (ExecutionItem item : activeTaskItems) {
        if (item == null || !toolKind.equals(item.kind())) {
          continue;
        }
        total += TOOL_EXECUTION_OVERHEAD_TOKENS;
        total += estimateTokens(item.name());
        total += estimateTokens(item.preview());
        total += estimateTokens(item.outputPreview());
      }
    }
    return Math.clamp(total, 0, Integer.MAX_VALUE);
  }

  private static ConversationLastCompactionView buildLastCompaction(
      ConversationCompactionRecord latestCompaction) {
    if (latestCompaction == null) {
      return null;
    }
    int savedTokensEstimate =
        Math.max(
            0,
            estimateTokensFromChars(latestCompaction.sourceChars())
                - estimateTokensFromChars(latestCompaction.summaryChars()));
    return ConversationLastCompactionView.builder()
        .compactedAt(latestCompaction.createdAt())
        .compactedTurns(latestCompaction.compactedTurns())
        .sourceChars(latestCompaction.sourceChars())
        .summaryChars(latestCompaction.summaryChars())
        .savedTokensEstimate(savedTokensEstimate)
        .build();
  }
}
