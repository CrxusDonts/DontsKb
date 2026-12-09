package com.donts.backend.agent.infrastructure.engine.context;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.context.ContextCompactionHistoryRecorder.ActiveCompaction;
import com.donts.backend.agent.infrastructure.engine.context.ContextCompactionPlanner.AppliedCompaction;
import com.donts.backend.agent.infrastructure.engine.context.ContextCompactionPlanner.SplitMessages;
import com.donts.backend.agent.infrastructure.engine.model.ContextOverflowDetector;
import com.donts.backend.agent.infrastructure.engine.model.ContextWindowOverflowException;
import com.donts.backend.agent.infrastructure.engine.model.ModelContextWindows;
import com.donts.backend.agent.infrastructure.engine.model.ModelWindowSpec;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.event.RequireExternalExecutionEvent;
import io.agentscope.core.event.TextBlockDeltaEvent;
import io.agentscope.core.event.ToolCallStartEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.middleware.MiddlewareBase;
import io.agentscope.core.middleware.ReasoningInput;
import io.agentscope.core.model.Model;
import io.agentscope.core.state.AgentState;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.CancellationException;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;
import java.util.function.Function;
import java.util.function.Supplier;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;
import reactor.core.scheduler.Schedulers;

/**
 * 任务内 L2 自动上下文摘要压缩中间件。
 *
 * <p>挂载在正式主 Harness 的 {@code onReasoning}（order = 5000，先于 TaskExecutionMiddleware），通过
 * AgentScope 官方 {@code RuntimeContext.resolveAgentState(ctx, agent).contextMutable()}
 * 原地写回压缩结果，零宿主文件写入：
 *
 * <ul>
 *   <li>前置主动压缩：经 L1 投影后估算超阈值且可压缩前缀不少于 2 个原子单元时触发；
 *   <li>应急兜底压缩：本轮尚未输出可见文本或工具调用时捕获 {@link ContextWindowOverflowException}，激进压缩并重试一次；
 *   <li>原子轮次保护：将含 {@code ToolUseBlock} 的助手消息与其紧随的全部 {@code ToolResultBlock} 打包为不可拆分的原子单元。
 * </ul>
 */
@Slf4j
public class ContextCompactionMiddleware implements MiddlewareBase {
  /**
   * 中间件执行顺序，早于 TaskExecutionMiddleware（10000）。
   */
  public static final int ORDER = 5000;

  /**
   * 执行时间线记录使用的固定条目名。
   */
  public static final String ITEM_NAME = "context_compaction";

  /**
   * 前置阈值触发原因编码。
   */
  public static final String REASON_THRESHOLD = "threshold";

  /**
   * 超窗应急兜底触发原因编码。
   */
  public static final String REASON_OVERFLOW_RECOVERY = "overflow_recovery";

  /**
   * 摘要模型单次调用最大输出 token 数，为推理模型预留足够思考余量。
   */
  public static final int COMPACTION_MAX_OUTPUT_TOKENS = 8192;

  /**
   * 单次摘要调用超时上限（秒）。
   */
  public static final Duration COMPACTION_CALL_TIMEOUT = Duration.ofSeconds(90);

  /**
   * L2 压缩边界或批量安全裁剪后保留的最近内联图片数量。
   */
  public static final int MAX_INLINE_IMAGES = 4;

  /**
   * 非 L2 压缩路径的内联图片迟滞安全上限（16 张 × ~150 KB ≈ 2.4 MB），超出后批量裁剪回 {@link #MAX_INLINE_IMAGES} 以保护前缀缓存。
   */
  public static final int HARD_MAX_INLINE_IMAGES = 16;

  /**
   * L2 压缩边界替换历史旧图片时使用的文字说明。
   */
  public static final String COMPACTED_IMAGE_PLACEHOLDER = "[已压缩历史图片]";

  /**
   * 专用于 L2 摘要调用的独立虚拟线程调度器，与主阻塞 I/O 池完全隔离以防嵌套等待死锁。
   */
  private static final Scheduler DEFAULT_COMPACTION_SCHEDULER =
      Schedulers.fromExecutorService(
          Executors.newThreadPerTaskExecutor(
              Thread.ofVirtual().name("dontskb-agent-l2-compaction-", 0).factory()));

  /**
   * 专用于单次摘要压缩的模型实例（独立记账，不覆写父在途投影）。
   */
  private final Model compactionModel;

  /**
   * 当前运行可信租约。
   */
  private final RunLease lease;

  /**
   * 当前租约与会话活跃状态检查回调。
   */
  private final BooleanSupplier active;

  /**
   * 阻塞模型与存储调用使用的有界调度器。
   */
  private final Scheduler blocking;

  /**
   * 独立虚拟线程上的摘要模型调用协作者。
   */
  private final ContextCompactionSummarizer summarizer;

  /**
   * 压缩执行时间线记录协作者。
   */
  private final ContextCompactionHistoryRecorder historyRecorder;

  /**
   * 构造带追踪门面的任务内 L2 上下文自动压缩中间件。
   *
   * @param compactionModel 专用于摘要生成的受控模型实例
   * @param history 执行轨迹存储端口，可为空
   * @param lease 当前运行租约
   * @param windowSpecSupplier 当前模型窗口配置供应器
   * @param active 运行活跃状态检查回调
   * @param blocking 有界阻塞调度器
   * @param tracer Langfuse 追踪门面
   */
  public ContextCompactionMiddleware(
      Model compactionModel,
      ExecutionHistoryStore history,
      RunLease lease,
      Supplier<ModelWindowSpec> windowSpecSupplier,
      BooleanSupplier active,
      Scheduler blocking,
      AgentTracer tracer) {
    this(
        compactionModel,
        history,
        lease,
        windowSpecSupplier,
        active,
        blocking,
        DEFAULT_COMPACTION_SCHEDULER,
        tracer);
  }

  /**
   * 构造显式指定摘要调度器与追踪门面的 L2 上下文自动压缩中间件。
   *
   * @param compactionModel 专用于摘要生成的受控模型实例
   * @param history 执行轨迹存储端口，可为空
   * @param lease 当前运行租约
   * @param windowSpecSupplier 当前模型窗口配置供应器
   * @param active 运行活跃状态检查回调
   * @param blocking 有界阻塞调度器
   * @param compactionScheduler 专用于摘要模型调用的独立虚拟线程调度器
   * @param tracer Langfuse 追踪门面
   */
  public ContextCompactionMiddleware(
      Model compactionModel,
      ExecutionHistoryStore history,
      RunLease lease,
      Supplier<ModelWindowSpec> windowSpecSupplier,
      BooleanSupplier active,
      Scheduler blocking,
      Scheduler compactionScheduler,
      AgentTracer tracer) {
    this.compactionModel = compactionModel;
    this.lease = lease;
    this.active = active;
    this.blocking = blocking;
    Scheduler resolvedCompactionScheduler =
        Objects.requireNonNullElse(compactionScheduler, DEFAULT_COMPACTION_SCHEDULER);
    AgentTracer resolvedTracer = Objects.requireNonNullElse(tracer, AgentTracer.noop());
    this.summarizer =
        new ContextCompactionSummarizer(
            compactionModel,
            lease,
            windowSpecSupplier,
            active,
            resolvedCompactionScheduler,
            resolvedTracer);
    this.historyRecorder = new ContextCompactionHistoryRecorder(history, lease);
  }

  @Override
  public int order() {
    return ORDER;
  }

  @Override
  public Flux<AgentEvent> onReasoning(
      Agent agent,
      RuntimeContext ctx,
      ReasoningInput input,
      Function<ReasoningInput, Flux<AgentEvent>> next) {
    return Flux.defer(
            () -> {
              if (active != null && !active.getAsBoolean()) {
                return Flux.error(new CancellationException());
              }
              AgentState state = RuntimeContext.resolveAgentState(ctx, agent);
              // 1. 推理前按投影后 token 估算检查是否命中主动压缩阈值；摘要调用在独立虚拟线程调度器上异步执行。
              return tryProactiveCompaction(state, input)
                  // 2. 放行推理并监听可见输出；若未输出即超窗则应急激进压缩并无缝重试一次。
                  .flatMapMany(prepared -> reasonWithEmergencyRecovery(state, prepared, next));
            })
        .subscribeOn(blocking);
  }

  private Mono<ReasoningInput> tryProactiveCompaction(AgentState state, ReasoningInput input) {
    if (input == null || input.messages() == null) {
      return Mono.justOrEmpty(input);
    }
    List<Msg> rawMessages = input.messages();
    if (CollectionUtils.isEmpty(rawMessages)) {
      return Mono.just(input);
    }
    if (compactionModel == null) {
      return ContextCompactionPlanner.countInlineImages(rawMessages) > HARD_MAX_INLINE_IMAGES
          ? Mono.just(
              ContextCompactionPlanner.applyInlineImageBound(
                  state, input, ContextCompactionPlanner.splitMessages(rawMessages)))
          : Mono.just(input);
    }
    int schemaTokens = ContextCompactionPlanner.estimateSchemaTokens(input.tools());
    ModelWindowSpec spec = summarizer.resolveWindowSpec();
    int trigger =
        ModelContextWindows.proactiveTrigger(spec.modelName(), spec.options(), schemaTokens);
    int beforeTokens = ContextCompactionPlanner.estimateTokens(rawMessages, schemaTokens);
    if (beforeTokens <= trigger) {
      if (ContextCompactionPlanner.countInlineImages(rawMessages) <= HARD_MAX_INLINE_IMAGES) {
        return Mono.just(input);
      }
      return Mono.just(
          ContextCompactionPlanner.applyInlineImageBound(
              state, input, ContextCompactionPlanner.splitMessages(rawMessages)));
    }
    SplitMessages split = ContextCompactionPlanner.splitMessages(rawMessages);
    List<List<Msg>> units = ContextCompactionPlanner.partitionAtomicTurns(split.turns());
    int tailBudget =
        ModelContextWindows.tailTokenBudget(spec.modelName(), spec.options(), schemaTokens);
    int splitIndex =
        ContextCompactionPlanner.selectSplitIndex(
            units,
            ContextCompactionPlanner.PROACTIVE_MIN_TAIL_UNITS,
            ContextCompactionPlanner.PROACTIVE_MIN_PREFIX_UNITS,
            tailBudget);
    if (splitIndex < ContextCompactionPlanner.PROACTIVE_MIN_PREFIX_UNITS) {
      return ContextCompactionPlanner.countInlineImages(rawMessages) > HARD_MAX_INLINE_IMAGES
          ? Mono.just(ContextCompactionPlanner.applyInlineImageBound(state, input, split))
          : Mono.just(input);
    }
    return compactAndApply(
            state, input, split, units, splitIndex, beforeTokens, schemaTokens, REASON_THRESHOLD)
        .onErrorResume(error -> handleProactiveFailure(input, error));
  }

  private Mono<ReasoningInput> handleProactiveFailure(ReasoningInput input, Throwable error) {
    if (error instanceof CancellationException) {
      return Mono.error(error);
    }
    if (error instanceof BusinessException business) {
      if (ContextCompactionHistoryRecorder.isFatalControlError(business.getCode())) {
        return Mono.error(business);
      }
      log.warn(
          "Agent 主动上下文压缩跳过，继续正常推理：taskId={}, errorCode={}",
          lease == null ? null : lease.taskId(),
          business.getCode().getCode());
      return Mono.just(input);
    }
    log.warn(
        "Agent 主动上下文压缩失败，降级继续推理：taskId={}, cause={}",
        lease == null ? null : lease.taskId(),
        error.getClass().getSimpleName());
    return Mono.just(input);
  }

  private Flux<AgentEvent> reasonWithEmergencyRecovery(
      AgentState state,
      ReasoningInput currentInput,
      Function<ReasoningInput, Flux<AgentEvent>> next) {
    AtomicBoolean visibleOutputEmitted = new AtomicBoolean(false);
    AtomicBoolean emergencyRetried = new AtomicBoolean(false);
    return next.apply(currentInput)
        .doOnNext(
            event -> {
              if (isVisibleClientOutput(event)) {
                visibleOutputEmitted.set(true);
              }
            })
        .onErrorResume(
            error -> {
              if (!isOverflowFailure(error)) {
                return Flux.error(error);
              }
              if (visibleOutputEmitted.get() || !emergencyRetried.compareAndSet(false, true)) {
                return Flux.error(new BusinessException(ErrorCode.AGENT_SCOPE_REQUIRED));
              }
              return tryEmergencyCompaction(state, currentInput)
                  .switchIfEmpty(Mono.error(new BusinessException(ErrorCode.AGENT_SCOPE_REQUIRED)))
                  .flatMapMany(
                      retried ->
                          next.apply(retried)
                              .onErrorMap(
                                  retryError ->
                                      isOverflowFailure(retryError)
                                          ? new BusinessException(ErrorCode.AGENT_SCOPE_REQUIRED)
                                          : retryError));
            });
  }

  private Mono<ReasoningInput> tryEmergencyCompaction(AgentState state, ReasoningInput input) {
    if (compactionModel == null || input == null || input.messages() == null) {
      return Mono.empty();
    }
    if (active != null && !active.getAsBoolean()) {
      return Mono.error(new CancellationException());
    }
    List<Msg> rawMessages = input.messages();
    SplitMessages split = ContextCompactionPlanner.splitMessages(rawMessages);
    List<List<Msg>> units = ContextCompactionPlanner.partitionAtomicTurns(split.turns());
    int splitIndex =
        ContextCompactionPlanner.selectSplitIndex(
            units,
            ContextCompactionPlanner.EMERGENCY_MIN_TAIL_UNITS,
            ContextCompactionPlanner.EMERGENCY_MIN_PREFIX_UNITS,
            0);
    if (splitIndex < ContextCompactionPlanner.EMERGENCY_MIN_PREFIX_UNITS) {
      return Mono.empty();
    }
    int schemaTokens = ContextCompactionPlanner.estimateSchemaTokens(input.tools());
    int beforeTokens = ContextCompactionPlanner.estimateTokens(rawMessages, schemaTokens);
    return compactAndApply(
            state,
            input,
            split,
            units,
            splitIndex,
            beforeTokens,
            schemaTokens,
            REASON_OVERFLOW_RECOVERY)
        .onErrorResume(this::handleEmergencyFailure);
  }

  private Mono<ReasoningInput> handleEmergencyFailure(Throwable error) {
    if (error instanceof CancellationException) {
      return Mono.error(error);
    }
    if (error instanceof BusinessException business) {
      if (ContextCompactionHistoryRecorder.isFatalControlError(business.getCode())) {
        return Mono.error(business);
      }
      log.warn(
          "Agent 应急上下文压缩失败：taskId={}, errorCode={}",
          lease == null ? null : lease.taskId(),
          business.getCode().getCode());
      return Mono.empty();
    }
    log.warn(
        "Agent 应急上下文压缩异常：taskId={}, cause={}",
        lease == null ? null : lease.taskId(),
        error.getClass().getSimpleName());
    return Mono.empty();
  }

  private Mono<ReasoningInput> compactAndApply(
      AgentState state,
      ReasoningInput input,
      SplitMessages split,
      List<List<Msg>> units,
      int splitIndex,
      int beforeTokens,
      int schemaTokens,
      String reason) {
    Instant startedAt = Instant.now();
    // 1. 收集前缀原子单元并格式化转录文本（不做 L1 原地改写，保持不可变追加前缀）。
    List<Msg> prefixMessages = ContextCompactionPlanner.flatten(units.subList(0, splitIndex));
    String transcript = ContextCompactionTranscriptRenderer.formatTranscript(prefixMessages);
    if (StringUtils.isBlank(transcript)) {
      return Mono.just(input);
    }
    // 2. 摘要调用前先落盘 running 态执行项并更新任务阶段，确保前端实时呈现压缩进度。
    ActiveCompaction activeCompaction = historyRecorder.start(startedAt, reason);
    AtomicBoolean settled = new AtomicBoolean(false);
    // 3. 在独立虚拟线程调度器上非阻塞调用受控摘要模型生成结构化交接摘要，绝不占用主阻塞池或写宿主磁盘。
    return summarizer
        .summarizeAsync(transcript)
        .map(
            summaryText -> {
              if (StringUtils.isBlank(summaryText)) {
                throw new IllegalStateException("Compaction summary is empty");
              }
              // 4. 拼装压缩后的上下文消息，在 L2 边界将尾部超出 4 张的历史图片替换为文字说明并原地写回 AgentState。
              AppliedCompaction applied =
                  ContextCompactionPlanner.applyCompactedSummary(
                      state, input, split, units, splitIndex, schemaTokens, summaryText);
              // 5. 将压缩终态与完整交接摘要记入结构化执行轨迹，供前端按需展开查看。
              if (settled.compareAndSet(false, true)) {
                historyRecorder.complete(
                    activeCompaction, beforeTokens, applied.afterTokens(), splitIndex, summaryText);
              }
              return applied.rebuiltInput();
            })
        .doOnError(
            error -> {
              if (settled.compareAndSet(false, true)) {
                if (error instanceof CancellationException) {
                  historyRecorder.cancel(activeCompaction, cancellationPreview(reason));
                } else {
                  historyRecorder.fail(activeCompaction, failurePreview(reason));
                }
              }
            })
        .doOnCancel(
            () -> {
              if (settled.compareAndSet(false, true)) {
                historyRecorder.cancel(activeCompaction, cancellationPreview(reason));
              }
            });
  }

  private static String failurePreview(String reason) {
    String label = REASON_OVERFLOW_RECOVERY.equals(reason) ? "超窗兜底" : "阈值触发";
    return "上下文压缩失败（" + label + "）";
  }

  private static String cancellationPreview(String reason) {
    String label = REASON_OVERFLOW_RECOVERY.equals(reason) ? "超窗兜底" : "阈值触发";
    return "上下文压缩已取消（" + label + "）";
  }

  static String compactionReasoningEffort(String configured) {
    return compactionReasoningEffort(configured, List.of());
  }

  static String compactionReasoningEffort(
      String configured, List<String> effectiveSupportedEfforts) {
    return ModelReasoningEffortPolicy.compactionEffort(configured, effectiveSupportedEfforts);
  }

  static List<List<Msg>> partitionAtomicTurns(List<Msg> messages) {
    return ContextCompactionPlanner.partitionAtomicTurns(messages);
  }

  static int selectSplitIndex(
      List<List<Msg>> units, int minTailUnits, int minPrefixUnits, int tailTokenBudget) {
    return ContextCompactionPlanner.selectSplitIndex(
        units, minTailUnits, minPrefixUnits, tailTokenBudget);
  }

  static int countInlineImages(List<Msg> messages) {
    return ContextCompactionPlanner.countInlineImages(messages);
  }

  static List<Msg> pruneExcessInlineImages(List<Msg> messages, int maxKeep) {
    return ContextCompactionPlanner.pruneExcessInlineImages(messages, maxKeep);
  }

  private static boolean isVisibleClientOutput(AgentEvent event) {
    if (event instanceof TextBlockDeltaEvent delta) {
      return StringUtils.isNotEmpty(delta.getDelta());
    }
    return event instanceof ToolCallStartEvent
        || event instanceof AgentResultEvent
        || event instanceof RequireExternalExecutionEvent;
  }

  private static boolean isOverflowFailure(Throwable error) {
    return ContextOverflowDetector.findIn(error) != null
        || ContextOverflowDetector.isContextOverflow(error);
  }
}
