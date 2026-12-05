package com.donts.backend.agent.infrastructure.engine.context;

import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemKind;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolCatalog;
import com.donts.backend.agent.domain.task.model.AgentToolMetadata;
import com.donts.backend.agent.infrastructure.engine.model.ContextOverflowDetector;
import com.donts.backend.agent.infrastructure.engine.model.ContextWindowOverflowException;
import com.donts.backend.agent.infrastructure.engine.model.ModelContextWindows;
import com.donts.backend.agent.infrastructure.engine.model.ModelWindowSpec;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.TraceRequest;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.event.RequireExternalExecutionEvent;
import io.agentscope.core.event.RequireUserConfirmEvent;
import io.agentscope.core.event.TextBlockDeltaEvent;
import io.agentscope.core.event.ToolCallStartEvent;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ThinkingBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.MiddlewareBase;
import io.agentscope.core.middleware.ReasoningInput;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.state.AgentState;
import io.agentscope.extensions.model.gemini.GeminiChatModel;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import io.agentscope.harness.agent.memory.compaction.TokenCounterUtil;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;
import java.util.function.Function;
import java.util.function.Supplier;
import lombok.extern.slf4j.Slf4j;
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
  /** 中间件执行顺序，早于 TaskExecutionMiddleware（10000）。 */
  public static final int ORDER = 5000;

  /** 执行时间线记录使用的固定条目名。 */
  public static final String ITEM_NAME = "context_compaction";

  /** 前置阈值触发原因编码。 */
  public static final String REASON_THRESHOLD = "threshold";

  /** 超窗应急兜底触发原因编码。 */
  public static final String REASON_OVERFLOW_RECOVERY = "overflow_recovery";

  /** 主动压缩最少保留的尾部原子单元数。 */
  private static final int PROACTIVE_MIN_TAIL_UNITS = 2;

  /** 主动压缩要求的最少可压缩前缀原子单元数。 */
  private static final int PROACTIVE_MIN_PREFIX_UNITS = 2;

  /** 应急压缩最少保留的尾部原子单元数。 */
  private static final int EMERGENCY_MIN_TAIL_UNITS = 1;

  /** 应急压缩要求的最少可压缩前缀原子单元数。 */
  private static final int EMERGENCY_MIN_PREFIX_UNITS = 1;

  /** 摘要模型单次调用最大输出 token 数，为推理模型预留足够思考余量。 */
  public static final int COMPACTION_MAX_OUTPUT_TOKENS = 8192;

  /** 单次摘要正文最大字符数，防止异常上游返回过长文本。 */
  private static final int MAX_SUMMARY_CHARS = 12_000;

  /** 喂给摘要模型的历史文本最大字符数，避免摘要请求自身再次超窗。 */
  private static final int MAX_TRANSCRIPT_CHARS = 240_000;

  /** 单条工具返回在摘要转录中的最大字符数。 */
  private static final int MAX_SINGLE_BLOCK_CHARS = 16_000;

  /** 单次摘要调用超时上限（秒）。 */
  public static final Duration COMPACTION_CALL_TIMEOUT = Duration.ofSeconds(90);

  /** 终止标记写入异常消息时的最大字符数。 */
  private static final int MAX_FINISH_REASON_CHARS = 64;

  /** 专用于 L2 摘要调用的独立虚拟线程调度器，与主阻塞 I/O 池完全隔离以防嵌套等待死锁。 */
  private static final Scheduler DEFAULT_COMPACTION_SCHEDULER =
      Schedulers.fromExecutorService(
          Executors.newThreadPerTaskExecutor(
              Thread.ofVirtual().name("dontskb-agent-l2-compaction-", 0).factory()));

  /** 压缩交接消息前缀标记。 */
  private static final String HANDOFF_PREFIX = "【已自动压缩的较早执行上下文摘要】\n";

  /** 单任务内联保留的最大图片数量，超出后仅在 L2 压缩边界替换较早图片。 */
  public static final int MAX_INLINE_IMAGES = 4;

  /** L2 压缩边界替换历史旧图片时使用的文字说明。 */
  public static final String COMPACTED_IMAGE_PLACEHOLDER = "[已压缩历史图片]";

  /** 专用于单次摘要压缩的模型实例（独立记账，不覆写父在途投影）。 */
  private final Model compactionModel;

  /** 结构化执行轨迹持久化端口。 */
  private final ExecutionHistoryStore history;

  /** 当前运行可信租约。 */
  private final RunLease lease;

  /** 获取当前生效模型名称与执行选项的供应器。 */
  private final Supplier<ModelWindowSpec> windowSpecSupplier;

  /** 当前租约与会话活跃状态检查回调。 */
  private final BooleanSupplier active;

  /** 阻塞模型与存储调用使用的有界调度器。 */
  private final Scheduler blocking;

  /** 独立于主阻塞池的 L2 摘要调用调度器。 */
  private final Scheduler compactionScheduler;

  /** 可选 Langfuse OTel 追踪门面。 */
  private final AgentTracer tracer;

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
    this.history = history;
    this.lease = lease;
    this.windowSpecSupplier = windowSpecSupplier;
    this.active = active;
    this.blocking = blocking;
    this.compactionScheduler =
        compactionScheduler == null ? DEFAULT_COMPACTION_SCHEDULER : compactionScheduler;
    this.tracer = tracer == null ? AgentTracer.noop() : tracer;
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
    if (rawMessages.isEmpty()) {
      return Mono.just(input);
    }
    if (compactionModel == null) {
      return countInlineImages(rawMessages) > MAX_INLINE_IMAGES
          ? Mono.just(applyInlineImageBound(state, input, splitMessages(rawMessages)))
          : Mono.just(input);
    }
    int schemaTokens = estimateSchemaTokens(input.tools());
    ModelWindowSpec spec = resolveWindowSpec();
    int trigger =
        ModelContextWindows.proactiveTrigger(spec.modelName(), spec.options(), schemaTokens);
    int beforeTokens = estimateTokens(rawMessages, schemaTokens);
    if (beforeTokens <= trigger) {
      if (countInlineImages(rawMessages) <= MAX_INLINE_IMAGES) {
        return Mono.just(input);
      }
      return Mono.just(applyInlineImageBound(state, input, splitMessages(rawMessages)));
    }
    SplitMessages split = splitMessages(rawMessages);
    List<List<Msg>> units = partitionAtomicTurns(split.turns());
    int tailBudget =
        ModelContextWindows.tailTokenBudget(spec.modelName(), spec.options(), schemaTokens);
    int splitIndex =
        selectSplitIndex(units, PROACTIVE_MIN_TAIL_UNITS, PROACTIVE_MIN_PREFIX_UNITS, tailBudget);
    if (splitIndex < PROACTIVE_MIN_PREFIX_UNITS) {
      return countInlineImages(rawMessages) > MAX_INLINE_IMAGES
          ? Mono.just(applyInlineImageBound(state, input, split))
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
      if (isFatalControlError(business.getCode())) {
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
    SplitMessages split = splitMessages(rawMessages);
    List<List<Msg>> units = partitionAtomicTurns(split.turns());
    int splitIndex =
        selectSplitIndex(units, EMERGENCY_MIN_TAIL_UNITS, EMERGENCY_MIN_PREFIX_UNITS, 0);
    if (splitIndex < EMERGENCY_MIN_PREFIX_UNITS) {
      return Mono.empty();
    }
    int schemaTokens = estimateSchemaTokens(input.tools());
    int beforeTokens = estimateTokens(rawMessages, schemaTokens);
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
      if (isFatalControlError(business.getCode())) {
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
    List<Msg> prefixMessages = flatten(units.subList(0, splitIndex));
    String transcript = formatTranscript(prefixMessages);
    if (transcript.isBlank()) {
      return Mono.just(input);
    }
    // 2. 在独立虚拟线程调度器上非阻塞调用受控摘要模型生成结构化交接摘要，绝不占用主阻塞池或写宿主磁盘。
    return summarizeAsync(transcript)
        .map(
            summaryText -> {
              if (summaryText == null || summaryText.isBlank()) {
                throw new IllegalStateException("Compaction summary is empty");
              }
              // 3. 拼装压缩后的上下文消息，在 L2 边界将尾部超出 4 张的历史图片替换为文字说明并原地写回 AgentState。
              Msg handoff =
                  Msg.builder()
                      .role(MsgRole.USER)
                      .textContent(HANDOFF_PREFIX + summaryText)
                      .build();
              List<Msg> tailMessages =
                  pruneExcessInlineImages(
                      flatten(units.subList(splitIndex, units.size())), MAX_INLINE_IMAGES);
              List<Msg> compactedContext = new ArrayList<>();
              compactedContext.addAll(split.internalSystems());
              compactedContext.add(handoff);
              compactedContext.addAll(tailMessages);
              if (state != null) {
                List<Msg> mutable = state.contextMutable();
                mutable.clear();
                mutable.addAll(compactedContext);
              }
              List<Msg> rebuiltMessages = new ArrayList<>(compactedContext.size() + 1);
              if (split.leadingSystem() != null) {
                rebuiltMessages.add(split.leadingSystem());
              }
              rebuiltMessages.addAll(compactedContext);
              int afterTokens = estimateTokens(rebuiltMessages, schemaTokens);
              // 4. 将压缩事件与完整交接摘要记入结构化执行轨迹，供前端按需展开查看。
              recordCompactionItem(
                  startedAt, beforeTokens, afterTokens, splitIndex, reason, summaryText);
              return new ReasoningInput(rebuiltMessages, input.tools(), input.options());
            });
  }

  private Mono<String> summarizeAsync(String transcript) {
    Map<String, Object> metadata = new LinkedHashMap<>();
    if (lease != null) {
      metadata.put("task_id", lease.taskId());
      metadata.put("run_id", lease.runId());
    }
    TraceRequest traceRequest =
        TraceRequest.builder()
            .spanName("dontskb.context.compaction")
            .observationType("span")
            .input(transcript)
            .metadata(metadata)
            .build();
    return tracer.traceMono(
        traceRequest,
        ignoredSpan ->
            Mono.defer(
                    () -> {
                      if (active != null && !active.getAsBoolean()) {
                        return Mono.error(new CancellationException());
                      }
                      Msg system =
                          Msg.builder()
                              .role(MsgRole.SYSTEM)
                              .textContent(AgentPrompt.CONTEXT_COMPACTION.text())
                              .build();
                      Msg user = Msg.builder().role(MsgRole.USER).textContent(transcript).build();
                      List<Msg> prompt = List.of(system, user);
                      ModelWindowSpec spec = resolveWindowSpec();
                      int maxTokens =
                          spec.options() == null
                              ? COMPACTION_MAX_OUTPUT_TOKENS
                              : Math.min(
                                  COMPACTION_MAX_OUTPUT_TOKENS, spec.options().maxOutputTokens());
                      String reasoningEffort =
                          compactionReasoningEffort(
                              spec.options() == null ? null : spec.options().reasoningEffort(),
                              spec.effectiveSupportedEfforts());
                      GenerateOptions.Builder optionsBuilder =
                          GenerateOptions.builder().maxTokens(maxTokens);
                      if (reasoningEffort != null) {
                        optionsBuilder.reasoningEffort(reasoningEffort);
                      }
                      GenerateOptions options = optionsBuilder.build();
                      boolean strictTerminal =
                          compactionModel instanceof GeminiChatModel
                              || compactionModel instanceof OpenAIResponsesChatModel;
                      return compactionModel.stream(prompt, List.of(), options)
                          .reduce(
                              new CompactionSummaryAccumulator(strictTerminal),
                              CompactionSummaryAccumulator::accept)
                          .map(CompactionSummaryAccumulator::finish)
                          .timeout(COMPACTION_CALL_TIMEOUT);
                    })
                .subscribeOn(compactionScheduler));
  }

  /**
   * 委派给统一思考强度策略计算 L2 摘要降档强度（默认模型支持列表为空时按 low 降档）。
   *
   * @param configured 当前生效模型的推理强度
   * @return 适用于 L2 摘要生成的推理强度
   */
  static String compactionReasoningEffort(String configured) {
    return compactionReasoningEffort(configured, List.of());
  }

  /**
   * 委派给 {@link ModelReasoningEffortPolicy#compactionEffort} 计算 L2 摘要降档强度，
   * 支持对不支持 low 的旗舰模型（如 gpt-5.4-pro）保底降档至其最低可用档位。
   *
   * @param configured 当前生效模型的推理强度
   * @param effectiveSupportedEfforts 当前模型生效支持的思考强度列表
   * @return 适用于 L2 摘要生成的推理强度
   */
  static String compactionReasoningEffort(
      String configured, List<String> effectiveSupportedEfforts) {
    return ModelReasoningEffortPolicy.compactionEffort(configured, effectiveSupportedEfforts);
  }

  /** L2 自动摘要流式响应累加器，统一核验终止状态与非空摘要。 */
  private static final class CompactionSummaryAccumulator {
    /** 官方流式提供方是否强制要求完整终止标记。 */
    private final boolean strictTerminal;

    /** 累积的脱敏前正文缓冲。 */
    private final StringBuilder text = new StringBuilder();

    /** 是否已观测到合法终止标记。 */
    private boolean completed;

    private CompactionSummaryAccumulator(boolean strictTerminal) {
      this.strictTerminal = strictTerminal;
    }

    private CompactionSummaryAccumulator accept(ChatResponse chunk) {
      if (chunk == null) {
        return this;
      }
      String finish = chunk.getFinishReason();
      if (finish != null) {
        if (!"completed".equalsIgnoreCase(finish) && !"stop".equalsIgnoreCase(finish)) {
          String safeFinish = TraceText.limit(TraceText.scrub(finish), MAX_FINISH_REASON_CHARS);
          throw new IllegalStateException(
              "Incomplete compaction summary reply: finishReason=" + safeFinish);
        }
        completed = true;
      }
      if (chunk.getContent() == null) {
        return this;
      }
      for (ContentBlock block : chunk.getContent()) {
        if (block instanceof ToolUseBlock) {
          throw new IllegalStateException("Unexpected tool call during compaction");
        }
        if (block instanceof TextBlock delta && delta.getText() != null) {
          int remaining = MAX_SUMMARY_CHARS - text.length();
          if (remaining > 0) {
            text.append(TraceText.limit(delta.getText(), remaining));
          }
        }
      }
      return this;
    }

    private String finish() {
      if (strictTerminal && !completed) {
        throw new IllegalStateException("Missing terminal marker in compaction summary");
      }
      String safe = TraceText.limit(TraceText.scrub(text.toString().strip()), MAX_SUMMARY_CHARS);
      if (safe.isBlank()) {
        throw new IllegalStateException("Compaction summary is empty");
      }
      return safe;
    }
  }

  private void recordCompactionItem(
      Instant startedAt,
      int beforeTokens,
      int afterTokens,
      int compactedUnits,
      String reason,
      String summaryText) {
    if (history == null || lease == null) {
      return;
    }
    Instant finishedAt = Instant.now();
    long durationMillis = Math.max(0L, Duration.between(startedAt, finishedAt).toMillis());
    int savedTokens = Math.max(0, beforeTokens - afterTokens);
    String reasonLabel = REASON_OVERFLOW_RECOVERY.equals(reason) ? "超窗兜底" : "阈值触发";
    String preview =
        "释放约 "
            + formatTokenCount(savedTokens)
            + " tokens · 压缩 "
            + compactedUnits
            + " 轮（"
            + reasonLabel
            + "）";
    Map<String, Object> metadata = new LinkedHashMap<>();
    metadata.put("reason", reason);
    metadata.put("beforeTokens", beforeTokens);
    metadata.put("afterTokens", afterTokens);
    metadata.put("savedTokens", savedTokens);
    metadata.put("compactedUnits", compactedUnits);
    String safeSummary = TraceText.scrub(summaryText);
    AgentToolMetadata meta = AgentToolCatalog.resolve(ITEM_NAME);
    ExecutionItem item =
        ExecutionItem.builder()
            .id(UUID.randomUUID().toString())
            .taskId(lease.taskId())
            .callId("compaction-" + UUID.randomUUID())
            .kind(ExecutionItemKind.COMPACTION.getCode())
            .name(ITEM_NAME)
            .status(ExecutionItemStatus.COMPLETED.getCode())
            .preview(TraceText.limit(preview, 500))
            .outputPreview(TraceText.limit(safeSummary, 200))
            .durationMillis(durationMillis)
            .startedAt(startedAt)
            .finishedAt(finishedAt)
            .revision(1)
            .displayLabel(meta.displayLabel())
            .category(meta.category().getCode())
            .batchable(meta.batchable())
            .build();
    ExecutionItemDetail detail =
        new ExecutionItemDetail(
            item,
            JsonUtils.toJson(metadata),
            safeSummary,
            false,
            summaryText.length() >= MAX_SUMMARY_CHARS);
    try {
      history.toolExecution(lease, detail);
    } catch (BusinessException lost) {
      if (isFatalControlError(lost.getCode())) {
        throw lost;
      }
      log.warn(
          "Agent 上下文压缩执行项记录失败：taskId={}, errorCode={}", lease.taskId(), lost.getCode().getCode());
    }
  }

  /**
   * 将非系统消息切分为不可拆分的原子轮次单元：含 {@code ToolUseBlock} 的助手消息与其紧随全部工具返回打包在同一单元内。
   *
   * @param messages 非系统历史消息序列
   * @return 按原顺序排列的原子轮次单元列表
   */
  static List<List<Msg>> partitionAtomicTurns(List<Msg> messages) {
    List<List<Msg>> units = new ArrayList<>();
    int index = 0;
    while (index < messages.size()) {
      Msg current = messages.get(index);
      if (current.getRole() == MsgRole.ASSISTANT && hasToolUse(current)) {
        List<Msg> unit = new ArrayList<>();
        unit.add(current);
        index++;
        while (index < messages.size() && isToolResultMessage(messages.get(index))) {
          unit.add(messages.get(index));
          index++;
        }
        units.add(List.copyOf(unit));
      } else if (isToolResultMessage(current)) {
        if (units.isEmpty()) {
          units.add(List.of(current));
        } else {
          List<Msg> merged = new ArrayList<>(units.getLast());
          merged.add(current);
          units.set(units.size() - 1, List.copyOf(merged));
        }
        index++;
      } else {
        units.add(List.of(current));
        index++;
      }
    }
    return List.copyOf(units);
  }

  static int selectSplitIndex(
      List<List<Msg>> units, int minTailUnits, int minPrefixUnits, int tailTokenBudget) {
    if (units.size() < minTailUnits + minPrefixUnits) {
      return 0;
    }
    int kept = minTailUnits;
    int tailTokens = 0;
    for (int i = units.size() - minTailUnits; i < units.size(); i++) {
      tailTokens += TokenCounterUtil.calculateToken(units.get(i));
    }
    if (tailTokenBudget > 0) {
      while (units.size() - kept > minPrefixUnits) {
        List<Msg> candidate = units.get(units.size() - kept - 1);
        int candidateTokens = TokenCounterUtil.calculateToken(candidate);
        if (tailTokens + candidateTokens > tailTokenBudget) {
          break;
        }
        tailTokens += candidateTokens;
        kept++;
      }
    }
    return units.size() - kept;
  }

  private SplitMessages splitMessages(List<Msg> messages) {
    Msg leadingSystem = null;
    int start = 0;
    if (!messages.isEmpty() && messages.getFirst().getRole() == MsgRole.SYSTEM) {
      leadingSystem = messages.getFirst();
      start = 1;
    }
    List<Msg> internalSystems = new ArrayList<>();
    List<Msg> turns = new ArrayList<>();
    for (int i = start; i < messages.size(); i++) {
      Msg message = messages.get(i);
      if (message.getRole() == MsgRole.SYSTEM) {
        internalSystems.add(message);
      } else {
        turns.add(message);
      }
    }
    return new SplitMessages(leadingSystem, List.copyOf(internalSystems), List.copyOf(turns));
  }

  private ReasoningInput applyInlineImageBound(
      AgentState state, ReasoningInput input, SplitMessages split) {
    List<Msg> boundedTurns = pruneExcessInlineImages(split.turns(), MAX_INLINE_IMAGES);
    List<Msg> compactedContext = new ArrayList<>();
    compactedContext.addAll(split.internalSystems());
    compactedContext.addAll(boundedTurns);
    if (state != null) {
      List<Msg> mutable = state.contextMutable();
      mutable.clear();
      mutable.addAll(compactedContext);
    }
    List<Msg> rebuiltMessages = new ArrayList<>(compactedContext.size() + 1);
    if (split.leadingSystem() != null) {
      rebuiltMessages.add(split.leadingSystem());
    }
    rebuiltMessages.addAll(compactedContext);
    return new ReasoningInput(rebuiltMessages, input.tools(), input.options());
  }

  /**
   * 统计消息列表中直接附带或嵌套在工具回执中的内联图片总数。
   *
   * @param messages 待统计消息序列
   * @return 内联图片数量
   */
  static int countInlineImages(List<Msg> messages) {
    if (messages == null || messages.isEmpty()) {
      return 0;
    }
    int count = 0;
    for (Msg message : messages) {
      for (ContentBlock block : message.getContent()) {
        if (block instanceof ImageBlock) {
          count++;
        } else if (block instanceof ToolResultBlock result && result.getOutput() != null) {
          for (ContentBlock outputBlock : result.getOutput()) {
            if (outputBlock instanceof ImageBlock) {
              count++;
            }
          }
        }
      }
    }
    return count;
  }

  /**
   * 在 L2 压缩边界保留最近的 {@code maxKeep} 张内联图片，将更早超出的图片替换为简短文字说明。
   *
   * @param messages 待处理消息序列
   * @param maxKeep 最多保留的内联图片数
   * @return 处理后的消息列表
   */
  static List<Msg> pruneExcessInlineImages(List<Msg> messages, int maxKeep) {
    int total = countInlineImages(messages);
    if (total <= maxKeep) {
      return messages;
    }
    int[] remainingToReplace = {total - maxKeep};
    List<Msg> result = new ArrayList<>(messages.size());
    for (Msg message : messages) {
      if (remainingToReplace[0] <= 0) {
        result.add(message);
        continue;
      }
      result.add(replaceOldImagesInMessage(message, remainingToReplace));
    }
    return List.copyOf(result);
  }

  private static Msg replaceOldImagesInMessage(Msg message, int[] remainingToReplace) {
    List<ContentBlock> updated = new ArrayList<>(message.getContent().size());
    boolean changed = false;
    for (ContentBlock block : message.getContent()) {
      if (remainingToReplace[0] > 0 && block instanceof ImageBlock) {
        TextBlock placeholder = TextBlock.builder().text(COMPACTED_IMAGE_PLACEHOLDER).build();
        updated.add(placeholder);
        remainingToReplace[0]--;
        changed = true;
      } else if (remainingToReplace[0] > 0 && block instanceof ToolResultBlock toolResult) {
        ToolResultBlock replaced = replaceOldImagesInToolResult(toolResult, remainingToReplace);
        updated.add(replaced);
        changed |= replaced != toolResult;
      } else {
        updated.add(block);
      }
    }
    return changed ? message.withContent(updated) : message;
  }

  private static ToolResultBlock replaceOldImagesInToolResult(
      ToolResultBlock result, int[] remainingToReplace) {
    if (result.getOutput() == null || result.getOutput().isEmpty()) {
      return result;
    }
    List<ContentBlock> output = new ArrayList<>(result.getOutput().size());
    boolean changed = false;
    for (ContentBlock item : result.getOutput()) {
      if (remainingToReplace[0] > 0 && item instanceof ImageBlock) {
        TextBlock placeholder = TextBlock.builder().text(COMPACTED_IMAGE_PLACEHOLDER).build();
        output.add(placeholder);
        remainingToReplace[0]--;
        changed = true;
      } else {
        output.add(item);
      }
    }
    if (!changed) {
      return result;
    }
    return ToolResultBlock.builder()
        .id(result.getId())
        .name(result.getName())
        .state(result.getState())
        .metadata(result.getMetadata())
        .output(output)
        .build();
  }

  private int estimateTokens(List<Msg> messages, int schemaTokens) {
    return TokenCounterUtil.calculateToken(messages) + schemaTokens;
  }

  private static int estimateSchemaTokens(List<ToolSchema> tools) {
    if (tools == null || tools.isEmpty()) {
      return 0;
    }
    return (int) Math.ceil(JsonUtils.toJson(tools).length() / 2.5);
  }

  private ModelWindowSpec resolveWindowSpec() {
    ModelWindowSpec spec = windowSpecSupplier == null ? null : windowSpecSupplier.get();
    return spec == null ? new ModelWindowSpec(null, ModelExecutionOptions.defaults()) : spec;
  }

  private static boolean hasToolUse(Msg message) {
    return !message.getContentBlocks(ToolUseBlock.class).isEmpty();
  }

  private static boolean isToolResultMessage(Msg message) {
    return message.getRole() == MsgRole.TOOL
        || !message.getContentBlocks(ToolResultBlock.class).isEmpty();
  }

  private static boolean isVisibleClientOutput(AgentEvent event) {
    if (event instanceof TextBlockDeltaEvent delta) {
      return delta.getDelta() != null && !delta.getDelta().isEmpty();
    }
    return event instanceof ToolCallStartEvent
        || event instanceof AgentResultEvent
        || event instanceof RequireUserConfirmEvent
        || event instanceof RequireExternalExecutionEvent;
  }

  private static boolean isOverflowFailure(Throwable error) {
    return ContextOverflowDetector.findIn(error) != null
        || ContextOverflowDetector.isContextOverflow(error);
  }

  private static boolean isFatalControlError(ErrorCode code) {
    return code == ErrorCode.AGENT_LEASE_LOST
        || code == ErrorCode.UNAUTHENTICATED
        || code == ErrorCode.AGENT_BUDGET_EXHAUSTED;
  }

  private static List<Msg> flatten(List<List<Msg>> units) {
    List<Msg> flattened = new ArrayList<>();
    for (List<Msg> unit : units) {
      flattened.addAll(unit);
    }
    return flattened;
  }

  private static String formatTranscript(List<Msg> messages) {
    StringBuilder out = new StringBuilder();
    for (Msg message : messages) {
      if (out.length() >= MAX_TRANSCRIPT_CHARS) {
        break;
      }
      String section = renderMessage(message);
      if (section.isBlank()) {
        continue;
      }
      int remaining = MAX_TRANSCRIPT_CHARS - out.length();
      if (section.length() > remaining) {
        out.append(TraceText.limit(section, remaining));
        break;
      }
      out.append(section).append('\n');
    }
    return out.toString().strip();
  }

  private static String renderMessage(Msg message) {
    StringBuilder part = new StringBuilder();
    String roleLabel = message.getRole() == null ? "UNKNOWN" : message.getRole().name();
    part.append('[').append(roleLabel).append("]\n");
    for (ContentBlock block : message.getContent()) {
      appendRenderedBlock(part, block);
    }
    return part.toString();
  }

  private static void appendRenderedBlock(StringBuilder part, ContentBlock block) {
    if (block instanceof ThinkingBlock) {
      return;
    }
    if (block instanceof TextBlock text && text.getText() != null && !text.getText().isBlank()) {
      part.append(boundBlock(text.getText())).append('\n');
    } else if (block instanceof ToolUseBlock call) {
      String args = call.getInput() == null ? "{}" : JsonUtils.toJson(call.getInput());
      part.append("TOOL_CALL ")
          .append(call.getName())
          .append(" (id=")
          .append(call.getId())
          .append("): ")
          .append(boundBlock(args))
          .append('\n');
    } else if (block instanceof ToolResultBlock result) {
      part.append("TOOL_RESULT ")
          .append(result.getName())
          .append(" (id=")
          .append(result.getId())
          .append(", state=")
          .append(result.getState())
          .append("): ")
          .append(renderToolResultOutput(result))
          .append('\n');
    } else if (block instanceof ImageBlock) {
      part.append("[image omitted]\n");
    }
  }

  private static String renderToolResultOutput(ToolResultBlock result) {
    if (result.getOutput() == null || result.getOutput().isEmpty()) {
      return "";
    }
    StringBuilder out = new StringBuilder();
    for (ContentBlock block : result.getOutput()) {
      if (block instanceof TextBlock text && text.getText() != null) {
        out.append(text.getText());
      } else if (block instanceof ImageBlock) {
        out.append("[image]");
      }
    }
    return boundBlock(out.toString());
  }

  private static String boundBlock(String raw) {
    String safe = TraceText.scrub(raw);
    if (safe.length() <= MAX_SINGLE_BLOCK_CHARS) {
      return safe;
    }
    return TraceText.limit(safe, MAX_SINGLE_BLOCK_CHARS) + "…[truncated]";
  }

  private static String formatTokenCount(int tokens) {
    if (tokens >= 1000) {
      double thousands = tokens / 1000.0;
      return thousands >= 10.0
          ? String.format(Locale.ROOT, "%.0fk", thousands)
          : String.format(Locale.ROOT, "%.1fk", thousands);
    }
    return String.valueOf(tokens);
  }

  /**
   * 从 ReasoningInput 拆分出的系统提示词、内部系统消息与可压缩对话轮次消息。
   *
   * @param leadingSystem 框架置于首位的系统提示词，不存在时为 null
   * @param internalSystems 上下文中需常驻保留的其他系统消息列表
   * @param turns 可按原子轮次切分的非系统历史消息列表
   */
  private record SplitMessages(Msg leadingSystem, List<Msg> internalSystems, List<Msg> turns) {}
}
