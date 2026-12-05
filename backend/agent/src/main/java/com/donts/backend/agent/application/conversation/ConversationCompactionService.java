package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.dto.CompactConversationCommand;
import com.donts.backend.agent.application.conversation.dto.CompactableHistory;
import com.donts.backend.agent.application.conversation.dto.CompactionSummaryRequest;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionRecord;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionView;
import com.donts.backend.agent.application.conversation.dto.ConversationContextUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.ConversationPromptCacheUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.SaveConversationCompactionCommand;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionStore;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionSummarizer;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 手动会话级上下文压缩应用编排服务。
 *
 * <p>严格采用三段式异步编排，绝不在数据库事务内等待模型调用：
 *
 * <ol>
 *   <li>短事务加会话锁：核验归属与设备活跃、幂等重放、拒绝活动任务、收集上次锚点后历史并解析绑定模型；
 *   <li>无事务异步模型调用：在有界阻塞调度器与共享模型门禁下生成结构化交接摘要（≤ 8,000 字符）；
 *   <li>短事务原子提交：复验设备活跃与并发状态无漂移后，同事务写入压缩记录、可见系统边界消息与 SSE 事件。
 * </ol>
 */
@Service
public class ConversationCompactionService {
  /** 可选保留重点说明的最大 Unicode 码点数。 */
  public static final int MAX_INSTRUCTION_CODE_POINTS = 500;

  /** 落库摘要正文的最大允许字符数。 */
  public static final int MAX_SUMMARY_CHARS = 8_000;

  /** 喂给摘要模型的历史文本最大字符数，防止超长历史触发模型自身超窗。 */
  private static final int MAX_TRANSCRIPT_CHARS = 200_000;

  /** 单条问答文本在摘要输入中的最大字符数。 */
  private static final int MAX_SINGLE_TURN_CHARS = 12_000;

  /** 视为会话存在活动任务（禁止并发压缩）的任务状态集合。 */
  private static final Set<String> ACTIVE_TASK_STATUSES =
      Set.of(
          TaskStatus.QUEUED.getCode(),
          TaskStatus.RUNNING.getCode(),
          TaskStatus.STOPPING.getCode(),
          TaskStatus.WAITING_CONFIRMATION.getCode());

  /** 可信设备会话身份校验入口。 */
  private final ExecutionIdentity identity;

  /** 会话行锁、分支历史与最新事件序号读取端口。 */
  private final ConversationStore conversations;

  /** 会话任务列表读取端口。 */
  private final ConversationWorkingSetStore workingSetStore;

  /** 会话压缩记录与系统边界消息持久化端口。 */
  private final ConversationCompactionStore compactions;

  /** 会话绑定模型解析与选项读取端口。 */
  private final SessionModelAdmission modelSelections;

  /** 无事务异步生成会话交接摘要的引擎端口。 */
  private final ConversationCompactionSummarizer summarizer;

  /** 用于将第一段准备与第三段提交显式拆分为独立短事务的事务执行模板。 */
  private final TransactionOperations transactions;

  /** 第三段数据库提交使用的有界阻塞执行器，避免在 HTTP/Reactor 线程执行阻塞 JDBC 写入。 */
  private final Executor blockingExecutor;

  /** 可选注入的任务预算存储端口，用于在压缩后保留会话累计 Prompt 缓存命中统计。 */
  private final ObjectProvider<TaskBudgetStore> taskBudgets;

  /** 同实例内按 ownerId:conversationId:operationId 合并在途并发压缩重试，防止重复调用摘要模型。 */
  private final ConcurrentHashMap<String, PendingCompaction> inFlight = new ConcurrentHashMap<>();

  public ConversationCompactionService(
      ExecutionIdentity identity,
      ConversationStore conversations,
      ConversationWorkingSetStore workingSetStore,
      ConversationCompactionStore compactions,
      SessionModelAdmission modelSelections,
      ConversationCompactionSummarizer summarizer,
      ObjectProvider<PlatformTransactionManager> transactionManagerProvider,
      ObjectProvider<Executor> blockingExecutorProvider) {
    this(
        identity,
        conversations,
        workingSetStore,
        compactions,
        modelSelections,
        summarizer,
        transactionManagerProvider,
        blockingExecutorProvider,
        null);
  }

  /**
   * 供 Spring 容器装配的完整构造器。
   *
   * @param identity 可信执行身份端口
   * @param conversations 会话持久化端口
   * @param workingSetStore 会话任务查询端口
   * @param compactions 会话压缩持久化端口
   * @param modelSelections 会话模型绑定端口
   * @param summarizer 异步摘要生成端口
   * @param transactionManagerProvider 可选事务管理器提供者
   * @param blockingExecutorProvider 可选有界阻塞执行器提供者
   * @param taskBudgetsProvider 可选任务预算存储提供者
   */
  @Autowired
  public ConversationCompactionService(
      ExecutionIdentity identity,
      ConversationStore conversations,
      ConversationWorkingSetStore workingSetStore,
      ConversationCompactionStore compactions,
      SessionModelAdmission modelSelections,
      ConversationCompactionSummarizer summarizer,
      ObjectProvider<PlatformTransactionManager> transactionManagerProvider,
      @Qualifier("agentIoExecutor") ObjectProvider<Executor> blockingExecutorProvider,
      ObjectProvider<TaskBudgetStore> taskBudgetsProvider) {
    this.identity = identity;
    this.conversations = conversations;
    this.workingSetStore = workingSetStore;
    this.compactions = compactions;
    this.modelSelections = modelSelections;
    this.summarizer = summarizer;
    this.transactions = toTransactionOperations(transactionManagerProvider);
    Executor resolved =
        blockingExecutorProvider == null ? null : blockingExecutorProvider.getIfAvailable();
    this.blockingExecutor = resolved == null ? Runnable::run : resolved;
    this.taskBudgets = taskBudgetsProvider;
  }

  /**
   * 在当前认证请求上下文下异步执行手动会话上下文压缩。
   *
   * @param conversationId 目标会话标识
   * @param command 包含幂等操作标识与可选保留重点的命令
   * @return 异步完成的压缩结果视图
   */
  public CompletableFuture<ConversationCompactionView> compact(
      String conversationId, CompactConversationCommand command) {
    SessionReference session = identity.capture();
    return compact(session, conversationId, command);
  }

  /**
   * 使用已捕获的不可变可信会话引用异步执行三段式会话上下文压缩。
   *
   * @param session 已捕获的可信设备会话引用
   * @param conversationId 目标会话标识
   * @param command 包含幂等操作标识与可选保留重点的命令
   * @return 异步完成的压缩结果视图
   */
  public CompletableFuture<ConversationCompactionView> compact(
      SessionReference session, String conversationId, CompactConversationCommand command) {
    if (session == null || conversationId == null || conversationId.isBlank() || command == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String operationId = UuidStrings.require(command.operationId());
    String instruction = normalizeInstruction(command.instruction());
    String requestHash = fingerprint(session.ownerId(), conversationId, operationId, instruction);
    String dedupKey = session.ownerId() + ":" + conversationId + ":" + operationId;

    // 1. 本实例在途 operationId 去重：同指纹复用同一在途 Future，异指纹立即拒绝 409。
    CompletableFuture<ConversationCompactionView> shared = new CompletableFuture<>();
    PendingCompaction pending = new PendingCompaction(requestHash, shared);
    PendingCompaction existing = inFlight.putIfAbsent(dedupKey, pending);
    if (existing != null) {
      if (!Objects.equals(existing.requestHash(), requestHash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return existing.future();
    }

    // 2. 第一段短事务：锁定会话并完成归属/活跃/幂等/并发前置校验，收集待压缩历史与模型绑定后立即释放锁。
    PrepareOutcome outcome;
    try {
      outcome =
          transactions.execute(
              status -> prepare(session, conversationId, operationId, instruction, requestHash));
      if (outcome == null) {
        throw new BusinessException(ErrorCode.INTERNAL_ERROR);
      }
    } catch (RuntimeException | Error failure) {
      inFlight.remove(dedupKey, pending);
      shared.completeExceptionally(failure);
      throw failure;
    }
    if (outcome.replayed() != null) {
      inFlight.remove(dedupKey, pending);
      shared.complete(outcome.replayed());
      return shared;
    }

    // 3. 第二段无事务：在阻塞调度器与共享模型门禁下调用模型生成交接摘要；外部取消时级联取消下游摘要调用。
    PreparedCompaction prepared = outcome.prepared();
    CompactionSummaryRequest summaryRequest =
        CompactionSummaryRequest.builder()
            .ownerId(session.ownerId())
            .modelVersion(prepared.modelVersion())
            .options(prepared.options())
            .sourceTranscript(prepared.sourceTranscript())
            .instruction(prepared.instruction())
            .conversationId(conversationId)
            .effectiveSupportedEfforts(prepared.effectiveSupportedEfforts())
            .build();
    CompletableFuture<String> summaryFuture;
    try {
      summaryFuture = summarizer.summarize(summaryRequest);
    } catch (RuntimeException | Error failure) {
      inFlight.remove(dedupKey, pending);
      shared.completeExceptionally(failure);
      throw failure;
    }
    shared.whenComplete(
        (view, error) -> {
          inFlight.remove(dedupKey, pending);
          if (shared.isCancelled()) {
            summaryFuture.cancel(true);
          }
        });
    // 4. 第三段短事务：在有界阻塞执行器上核对未取消后再重新加锁提交，绝不阻塞 HTTP/Reactor 线程。
    summaryFuture
        .thenApplyAsync(
            summary -> {
              if (shared.isCancelled() || Thread.currentThread().isInterrupted()) {
                throw new CancellationException("Compaction cancelled before commit");
              }
              return transactions.execute(
                  status -> commit(session, conversationId, operationId, prepared, summary));
            },
            blockingExecutor)
        .whenComplete(
            (view, error) -> {
              inFlight.remove(dedupKey, pending);
              if (error != null) {
                shared.completeExceptionally(unwrapCompletion(error));
              } else {
                shared.complete(view);
              }
            });
    return shared;
  }

  private static Throwable unwrapCompletion(Throwable error) {
    Throwable current = error;
    while (current instanceof CompletionException && current.getCause() != null) {
      current = current.getCause();
    }
    return current;
  }

  private PrepareOutcome prepare(
      SessionReference session,
      String conversationId,
      String operationId,
      String instruction,
      String requestHash) {
    String ownerId = session.ownerId();
    conversations.lockForMessage(ownerId, conversationId);
    requireActiveSession(session);

    Optional<ConversationCompactionRecord> existing =
        compactions.findByOperation(ownerId, conversationId, operationId);
    if (existing.isPresent()) {
      return PrepareOutcome.ofReplay(
          verifyReplay(ownerId, conversationId, existing.get(), requestHash));
    }

    List<TaskView> tasks = workingSetStore.tasks(ownerId, conversationId);
    requireNoActiveTasks(tasks);

    ConversationCompactionRecord latest =
        compactions.findLatest(ownerId, conversationId).orElse(null);
    List<ConversationMessageView> forkHistory = conversations.forkHistory(ownerId, conversationId);
    CompactableHistory slice = ConversationHistory.collectForCompaction(forkHistory, tasks, latest);
    if (slice.exchanges().isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }

    ModelView model = modelSelections.admitForSession(session, conversationId);
    ModelExecutionOptions options = modelSelections.initialOptions(ownerId, conversationId);
    Optional<ModelProfileView> activeProfileOpt =
        modelSelections.effectiveProfile(ownerId, conversationId);
    List<String> effectiveSupportedEfforts =
        activeProfileOpt == null || activeProfileOpt.isEmpty()
            ? List.of()
            : activeProfileOpt.get().effectiveSupportedEfforts();
    int sourceChars = measureSourceChars(slice);
    String transcript = formatSourceTranscript(slice);
    PreparedCompaction prepared =
        new PreparedCompaction(
            model.version(),
            options,
            effectiveSupportedEfforts,
            transcript,
            instruction,
            requestHash,
            slice.anchorTaskId(),
            slice.anchorCreatedAt() == null ? Instant.now() : slice.anchorCreatedAt(),
            slice.latestTerminalTaskId(),
            latest == null ? null : latest.id(),
            slice.exchanges().size(),
            sourceChars);
    return PrepareOutcome.ofPrepared(prepared);
  }

  private ConversationCompactionView commit(
      SessionReference session,
      String conversationId,
      String operationId,
      PreparedCompaction prepared,
      String rawSummary) {
    String ownerId = session.ownerId();
    conversations.lockForMessage(ownerId, conversationId);
    requireActiveSession(session);

    Optional<ConversationCompactionRecord> existing =
        compactions.findByOperation(ownerId, conversationId, operationId);
    if (existing.isPresent()) {
      return verifyReplay(ownerId, conversationId, existing.get(), prepared.requestHash());
    }

    List<TaskView> currentTasks = workingSetStore.tasks(ownerId, conversationId);
    requireNoActiveTasks(currentTasks);

    ConversationCompactionRecord currentLatest =
        compactions.findLatest(ownerId, conversationId).orElse(null);
    String currentLatestId = currentLatest == null ? null : currentLatest.id();
    if (!Objects.equals(currentLatestId, prepared.expectedPreviousCompactionId())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    CompactableHistory currentSlice =
        ConversationHistory.collectForCompaction(List.of(), currentTasks, currentLatest);
    if (!Objects.equals(
        currentSlice.latestTerminalTaskId(), prepared.expectedLatestTerminalTaskId())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }

    String summary = normalizeSummary(rawSummary);
    String compactionId = UUID.randomUUID().toString();
    String messageId = UUID.randomUUID().toString();
    ConversationContextUsage postUsage =
        computePostCompactionUsage(
            ownerId,
            conversationId,
            compactionId,
            messageId,
            operationId,
            prepared,
            summary,
            currentTasks);
    SaveConversationCompactionCommand saveCommand =
        SaveConversationCompactionCommand.builder()
            .id(compactionId)
            .messageId(messageId)
            .conversationId(conversationId)
            .ownerId(ownerId)
            .operationId(operationId)
            .requestHash(prepared.requestHash())
            .anchorTaskId(prepared.anchorTaskId())
            .anchorCreatedAt(prepared.anchorCreatedAt())
            .compactedTurns(prepared.compactedTurns())
            .sourceChars(prepared.sourceChars())
            .summaryChars(summary.length())
            .instruction(prepared.instruction())
            .summaryText(summary)
            .contextUsage(postUsage)
            .build();
    return compactions.saveWithMessage(saveCommand);
  }

  private ConversationContextUsage computePostCompactionUsage(
      String ownerId,
      String conversationId,
      String compactionId,
      String messageId,
      String operationId,
      PreparedCompaction prepared,
      String summary,
      List<TaskView> currentTasks) {
    List<ConversationMessageView> forkHistory = conversations.forkHistory(ownerId, conversationId);
    Optional<ModelProfileView> profileOpt =
        modelSelections.effectiveProfile(ownerId, conversationId);
    ModelProfileView activeProfile = profileOpt == null ? null : profileOpt.orElse(null);
    ConversationCompactionRecord committed =
        ConversationCompactionRecord.builder()
            .id(compactionId)
            .conversationId(conversationId)
            .ownerId(ownerId)
            .operationId(operationId)
            .requestHash(prepared.requestHash())
            .anchorTaskId(prepared.anchorTaskId())
            .anchorCreatedAt(prepared.anchorCreatedAt())
            .compactedTurns(prepared.compactedTurns())
            .sourceChars(prepared.sourceChars())
            .summaryChars(summary.length())
            .instruction(prepared.instruction())
            .summaryText(summary)
            .messageId(messageId)
            .createdAt(Instant.now())
            .build();
    ConversationSnapshot postSnapshot =
        ConversationSnapshot.builder()
            .messages(forkHistory == null ? List.of() : forkHistory)
            .tasks(currentTasks == null ? List.of() : currentTasks)
            .references(List.of())
            .build();
    TaskBudgetStore budgetStore = taskBudgets == null ? null : taskBudgets.getIfAvailable();
    ConversationPromptCacheUsage promptCache =
        budgetStore == null ? null : budgetStore.promptCacheUsage(ownerId, conversationId);
    return ConversationContextUsageCalculator.calculate(
        postSnapshot, committed, activeProfile, List.of(), promptCache);
  }

  private ConversationCompactionView verifyReplay(
      String ownerId,
      String conversationId,
      ConversationCompactionRecord existing,
      String requestHash) {
    if (!Objects.equals(existing.requestHash(), requestHash)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    long sequence = conversations.currentSequence(ownerId, conversationId);
    return existing.view(sequence);
  }

  private void requireActiveSession(SessionReference session) {
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  }

  private static void requireNoActiveTasks(List<TaskView> tasks) {
    if (tasks == null) {
      return;
    }
    for (TaskView task : tasks) {
      if (ACTIVE_TASK_STATUSES.contains(task.status())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
    }
  }

  private static String normalizeInstruction(String raw) {
    if (raw == null) {
      return null;
    }
    String stripped = raw.strip();
    if (stripped.isEmpty()) {
      return null;
    }
    if (stripped.codePointCount(0, stripped.length()) > MAX_INSTRUCTION_CODE_POINTS
        || stripped.indexOf('\u0000') >= 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return stripped;
  }

  private static String normalizeSummary(String raw) {
    if (raw == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    String clean = TraceText.limit(TraceText.scrub(raw.strip()), MAX_SUMMARY_CHARS);
    if (clean.isBlank()) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return clean;
  }

  private static String fingerprint(
      String ownerId, String conversationId, String operationId, String instruction) {
    String normalized = instruction == null ? "" : instruction;
    return ContentDigests.sha256(
        ownerId + ":" + conversationId + ":" + operationId + ":" + normalized);
  }

  private static int measureSourceChars(CompactableHistory slice) {
    long total = slice.priorSummary() == null ? 0L : slice.priorSummary().length();
    for (ConversationExchange exchange : slice.exchanges()) {
      total += exchange.question() == null ? 0L : exchange.question().length();
      total += exchange.answer() == null ? 0L : exchange.answer().length();
      total += exchange.reason() == null ? 0L : exchange.reason().length();
    }
    return (int) Math.min(Integer.MAX_VALUE, total);
  }

  private static String formatSourceTranscript(CompactableHistory slice) {
    StringBuilder out = new StringBuilder();
    if (slice.priorSummary() != null && !slice.priorSummary().isBlank()) {
      out.append("### 前序压缩摘要\n").append(boundTurnText(slice.priorSummary())).append("\n\n");
    }
    int turn = 0;
    for (ConversationExchange exchange : slice.exchanges()) {
      turn++;
      if (out.length() >= MAX_TRANSCRIPT_CHARS) {
        break;
      }
      StringBuilder block = new StringBuilder();
      block.append("### 第 ").append(turn).append(" 轮");
      if (exchange.status() != null && !"completed".equals(exchange.status())) {
        block.append("（状态：").append(exchange.status());
        if (exchange.reason() != null && !exchange.reason().isBlank()) {
          block.append("，原因：").append(exchange.reason());
        }
        block.append("）");
      }
      block.append('\n');
      if (exchange.question() != null && !exchange.question().isBlank()) {
        block.append("用户：").append(boundTurnText(exchange.question())).append('\n');
      }
      if (exchange.answer() != null && !exchange.answer().isBlank()) {
        block.append("助手：").append(boundTurnText(exchange.answer())).append('\n');
      }
      block.append('\n');
      int remaining = MAX_TRANSCRIPT_CHARS - out.length();
      if (block.length() > remaining) {
        out.append(TraceText.limit(block.toString(), remaining));
        break;
      }
      out.append(block);
    }
    return out.toString().strip();
  }

  private static String boundTurnText(String text) {
    String safe = TraceText.scrub(text);
    if (safe.length() <= MAX_SINGLE_TURN_CHARS) {
      return safe;
    }
    return TraceText.limit(safe, MAX_SINGLE_TURN_CHARS) + "…[已截断]";
  }

  private static TransactionOperations toTransactionOperations(
      ObjectProvider<PlatformTransactionManager> provider) {
    PlatformTransactionManager manager = provider == null ? null : provider.getIfAvailable();
    if (manager == null) {
      return TransactionOperations.withoutTransaction();
    }
    return new TransactionTemplate(manager);
  }

  /**
   * 本实例内正在执行中的手动压缩去重记录。
   *
   * @param requestHash 规范化请求指纹，用于拦截同 operationId 异参数重放
   * @param future 共享的异步压缩结果 Future
   */
  private record PendingCompaction(
      String requestHash, CompletableFuture<ConversationCompactionView> future) {}

  /**
   * 第一段短事务输出：要么直接命中幂等重放，要么携带第二段摘要所需的全部不可变快照。
   *
   * @param replayed 命中幂等重放时的既有公开视图，否则为 null
   * @param prepared 准备就绪的压缩上下文快照，重放时为 null
   */
  private record PrepareOutcome(ConversationCompactionView replayed, PreparedCompaction prepared) {
    private static PrepareOutcome ofReplay(ConversationCompactionView view) {
      return new PrepareOutcome(view, null);
    }

    private static PrepareOutcome ofPrepared(PreparedCompaction prepared) {
      return new PrepareOutcome(null, prepared);
    }
  }

  /**
   * 第一段准备完成后跨越无事务模型调用传递至第三段提交的不可变并发核对快照。
   *
   * @param modelVersion 已校验的不可变模型版本标识
   * @param options 绑定模型执行选项
   * @param effectiveSupportedEfforts 当前模型生效支持的思考强度列表
   * @param sourceTranscript 格式化后的待压缩历史文本
   * @param instruction 规范化后的可选保留重点说明
   * @param requestHash 规范化请求指纹
   * @param anchorTaskId 本次压缩对应的最后终态任务标识，仅分支历史时为 null
   * @param anchorCreatedAt 锚点基准时刻
   * @param expectedLatestTerminalTaskId 准备阶段观测到的最新终态任务标识
   * @param expectedPreviousCompactionId 准备阶段观测到的上一次压缩记录标识
   * @param compactedTurns 涵盖的对话轮次数
   * @param sourceChars 源文本总字符数
   */
  private record PreparedCompaction(
      String modelVersion,
      ModelExecutionOptions options,
      List<String> effectiveSupportedEfforts,
      String sourceTranscript,
      String instruction,
      String requestHash,
      String anchorTaskId,
      Instant anchorCreatedAt,
      String expectedLatestTerminalTaskId,
      String expectedPreviousCompactionId,
      int compactedTurns,
      int sourceChars) {}
}
