package com.donts.backend.agent.infrastructure.engine.context;

import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemKind;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.model.ContextOverflowDetector;
import com.donts.backend.agent.infrastructure.engine.model.ContextWindowOverflowException;
import com.donts.backend.agent.infrastructure.engine.model.ModelContextWindows;
import com.donts.backend.agent.infrastructure.engine.model.ModelWindowSpec;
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
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;
import java.util.function.Function;
import java.util.function.Supplier;
import lombok.extern.slf4j.Slf4j;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Scheduler;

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

  /** 摘要模型单次调用最大输出 token 数。 */
  private static final int COMPACTION_MAX_OUTPUT_TOKENS = 4096;

  /** 单次摘要正文最大字符数，防止异常上游返回过长文本。 */
  private static final int MAX_SUMMARY_CHARS = 12_000;

  /** 喂给摘要模型的历史文本最大字符数，避免摘要请求自身再次超窗。 */
  private static final int MAX_TRANSCRIPT_CHARS = 240_000;

  /** 单条工具返回在摘要转录中的最大字符数。 */
  private static final int MAX_SINGLE_BLOCK_CHARS = 16_000;

  /** 单次摘要调用阻塞等待上限（秒）。 */
  private static final Duration COMPACTION_CALL_TIMEOUT = Duration.ofSeconds(120);

  /** 压缩交接消息前缀标记。 */
  private static final String HANDOFF_PREFIX = "【已自动压缩的较早执行上下文摘要】\n";

  /** 专用于单次摘要压缩的模型实例（独立记账，不覆写父在途投影）。 */
  private final Model compactionModel;

  /** L1 只读结果投影器，用于准确估算发往模型的净 token 占用。 */
  private final ToolResultProjection projection;

  /** 当前任务是否授权结果读取工具。 */
  private final boolean readerAuthorized;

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

  /**
   * 构造任务内 L2 上下文自动压缩中间件。
   *
   * @param compactionModel 专用于摘要生成的受控模型实例
   * @param projection L1 工具结果投影器，可为空
   * @param readerAuthorized 任务是否允许调用 {@code read_execution_result}
   * @param history 执行轨迹存储端口，可为空
   * @param lease 当前运行租约
   * @param windowSpecSupplier 当前模型窗口配置供应器
   * @param active 运行活跃状态检查回调
   * @param blocking 有界阻塞调度器
   */
  public ContextCompactionMiddleware(
      Model compactionModel,
      ToolResultProjection projection,
      boolean readerAuthorized,
      ExecutionHistoryStore history,
      RunLease lease,
      Supplier<ModelWindowSpec> windowSpecSupplier,
      BooleanSupplier active,
      Scheduler blocking) {
    this.compactionModel = compactionModel;
    this.projection = projection;
    this.readerAuthorized = readerAuthorized;
    this.history = history;
    this.lease = lease;
    this.windowSpecSupplier = windowSpecSupplier;
    this.active = active;
    this.blocking = blocking;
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
              // 1. 推理前按投影后 token 估算检查是否命中主动压缩阈值。
              ReasoningInput prepared = tryProactiveCompaction(state, input);
              // 2. 放行推理并监听可见输出；若未输出即超窗则应急激进压缩并无缝重试一次。
              return reasonWithEmergencyRecovery(state, prepared, next);
            })
        .subscribeOn(blocking);
  }

  private ReasoningInput tryProactiveCompaction(AgentState state, ReasoningInput input) {
    if (compactionModel == null || input == null || input.messages() == null) {
      return input;
    }
    List<Msg> rawMessages = input.messages();
    if (rawMessages.isEmpty()) {
      return input;
    }
    int schemaTokens = estimateSchemaTokens(input.tools());
    ModelWindowSpec spec = resolveWindowSpec();
    int trigger =
        ModelContextWindows.proactiveTrigger(spec.modelName(), spec.options(), schemaTokens);
    int beforeTokens = estimateTokens(rawMessages, schemaTokens);
    if (beforeTokens <= trigger) {
      return input;
    }
    SplitMessages split = splitMessages(rawMessages);
    List<List<Msg>> units = partitionAtomicTurns(split.turns());
    int tailBudget =
        ModelContextWindows.tailTokenBudget(spec.modelName(), spec.options(), schemaTokens);
    int splitIndex =
        selectSplitIndex(units, PROACTIVE_MIN_TAIL_UNITS, PROACTIVE_MIN_PREFIX_UNITS, tailBudget);
    if (splitIndex < PROACTIVE_MIN_PREFIX_UNITS) {
      return input;
    }
    try {
      return compactAndApply(
          state, input, split, units, splitIndex, beforeTokens, schemaTokens, REASON_THRESHOLD);
    } catch (CancellationException cancelled) {
      throw cancelled;
    } catch (BusinessException business) {
      if (isFatalControlError(business.getCode())) {
        throw business;
      }
      log.warn(
          "Agent 主动上下文压缩跳过，继续正常推理：taskId={}, errorCode={}",
          lease == null ? null : lease.taskId(),
          business.getCode().getCode());
      return input;
    } catch (RuntimeException failure) {
      log.warn(
          "Agent 主动上下文压缩失败，降级继续推理：taskId={}, cause={}",
          lease == null ? null : lease.taskId(),
          failure.getClass().getSimpleName());
      return input;
    }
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
              ReasoningInput retried = tryEmergencyCompaction(state, currentInput);
              if (retried == null) {
                return Flux.error(new BusinessException(ErrorCode.AGENT_SCOPE_REQUIRED));
              }
              return next.apply(retried)
                  .onErrorMap(
                      retryError ->
                          isOverflowFailure(retryError)
                              ? new BusinessException(ErrorCode.AGENT_SCOPE_REQUIRED)
                              : retryError);
            });
  }

  private ReasoningInput tryEmergencyCompaction(AgentState state, ReasoningInput input) {
    if (compactionModel == null || input == null || input.messages() == null) {
      return null;
    }
    if (active != null && !active.getAsBoolean()) {
      throw new CancellationException();
    }
    List<Msg> rawMessages = input.messages();
    SplitMessages split = splitMessages(rawMessages);
    List<List<Msg>> units = partitionAtomicTurns(split.turns());
    int splitIndex =
        selectSplitIndex(units, EMERGENCY_MIN_TAIL_UNITS, EMERGENCY_MIN_PREFIX_UNITS, 0);
    if (splitIndex < EMERGENCY_MIN_PREFIX_UNITS) {
      return null;
    }
    int schemaTokens = estimateSchemaTokens(input.tools());
    int beforeTokens = estimateTokens(rawMessages, schemaTokens);
    try {
      return compactAndApply(
          state,
          input,
          split,
          units,
          splitIndex,
          beforeTokens,
          schemaTokens,
          REASON_OVERFLOW_RECOVERY);
    } catch (CancellationException cancelled) {
      throw cancelled;
    } catch (BusinessException business) {
      if (isFatalControlError(business.getCode())) {
        throw business;
      }
      log.warn(
          "Agent 应急上下文压缩失败：taskId={}, errorCode={}",
          lease == null ? null : lease.taskId(),
          business.getCode().getCode());
      return null;
    } catch (RuntimeException failure) {
      log.warn(
          "Agent 应急上下文压缩异常：taskId={}, cause={}",
          lease == null ? null : lease.taskId(),
          failure.getClass().getSimpleName());
      return null;
    }
  }

  private ReasoningInput compactAndApply(
      AgentState state,
      ReasoningInput input,
      SplitMessages split,
      List<List<Msg>> units,
      int splitIndex,
      int beforeTokens,
      int schemaTokens,
      String reason) {
    Instant startedAt = Instant.now();
    // 1. 收集前缀原子单元并先过 L1 投影，保留 resultRef 存根同时避免摘要输入膨胀。
    List<Msg> prefixMessages = flatten(units.subList(0, splitIndex));
    List<Msg> projectedPrefix = projectReadOnly(prefixMessages);
    String transcript = formatTranscript(projectedPrefix);
    if (transcript.isBlank()) {
      return input;
    }
    // 2. 通过受控摘要模型生成结构化交接摘要，绝不写宿主磁盘。
    String summaryText = summarize(transcript);
    if (summaryText.isBlank()) {
      throw new IllegalStateException("Compaction summary is empty");
    }
    // 3. 拼装压缩后的上下文消息并原地写回 AgentState.contextMutable()，同时重建 ReasoningInput。
    Msg handoff =
        Msg.builder().role(MsgRole.USER).textContent(HANDOFF_PREFIX + summaryText).build();
    List<Msg> compactedContext = new ArrayList<>();
    compactedContext.addAll(split.internalSystems());
    compactedContext.add(handoff);
    compactedContext.addAll(flatten(units.subList(splitIndex, units.size())));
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
    recordCompactionItem(startedAt, beforeTokens, afterTokens, splitIndex, reason, summaryText);
    return new ReasoningInput(rebuiltMessages, input.tools(), input.options());
  }

  private String summarize(String transcript) {
    if (active != null && !active.getAsBoolean()) {
      throw new CancellationException();
    }
    Msg system =
        Msg.builder()
            .role(MsgRole.SYSTEM)
            .textContent(AgentPrompt.CONTEXT_COMPACTION.text())
            .build();
    Msg user = Msg.builder().role(MsgRole.USER).textContent(transcript).build();
    List<Msg> prompt = List.of(system, user);
    GenerateOptions options =
        GenerateOptions.builder().maxTokens(COMPACTION_MAX_OUTPUT_TOKENS).build();
    StringBuilder collected = new StringBuilder();
    List<ChatResponse> chunks =
        compactionModel.stream(prompt, List.of(), options)
            .collectList()
            .block(COMPACTION_CALL_TIMEOUT);
    if (chunks != null) {
      for (ChatResponse chunk : chunks) {
        appendSummaryChunk(collected, chunk);
      }
    }
    String safe = TraceText.scrub(collected.toString().strip());
    return TraceText.limit(safe, MAX_SUMMARY_CHARS);
  }

  private static void appendSummaryChunk(StringBuilder target, ChatResponse chunk) {
    if (chunk == null || chunk.getContent() == null) {
      return;
    }
    for (ContentBlock block : chunk.getContent()) {
      if (block instanceof ToolUseBlock) {
        throw new IllegalStateException("Unexpected tool call during compaction");
      }
      if (block instanceof TextBlock text && text.getText() != null) {
        int remaining = MAX_SUMMARY_CHARS - target.length();
        if (remaining > 0) {
          target.append(TraceText.limit(text.getText(), remaining));
        }
      }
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

  private List<Msg> projectReadOnly(List<Msg> messages) {
    if (!readerAuthorized || projection == null || lease == null) {
      return messages;
    }
    return projection.project(lease, messages, true, false);
  }

  private int estimateTokens(List<Msg> messages, int schemaTokens) {
    List<Msg> projected = projectReadOnly(messages);
    return TokenCounterUtil.calculateToken(projected) + schemaTokens;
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
