package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.Reason;
import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.model.dto.ModelTokenUsage;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.ModelDeadlines;
import com.donts.backend.agent.infrastructure.engine.context.ResultReadTool;
import com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.ModelCallTraceContext;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.agent.infrastructure.execution.task.ModelGateTimeoutException;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.google.genai.errors.ApiException;
import com.google.genai.errors.GenAiIOException;
import com.openai.errors.OpenAIIoException;
import com.openai.errors.OpenAIServiceException;
import io.agentscope.core.agent.accumulator.ToolCallsAccumulator;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.DataBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ThinkingBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.*;
import io.agentscope.extensions.model.gemini.GeminiChatModel;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import io.agentscope.harness.agent.memory.compaction.TokenCounterUtil;
import java.io.IOException;
import java.net.SocketTimeoutException;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/** 每次订阅独立提交选择与预算绑定，网络流只使用该次不可变绑定。 */
@Slf4j
@RequiredArgsConstructor
public class SelectedTaskModel implements Model {
  /** 私有推理状态在会话账本中的类别。 */
  private static final String PRIVATE_REASONING = "reasoning";

  /** 沙箱文件工具使用的相对路径参数。 */
  private static final String PATH = "path";

  /** 共享模型并发门禁排队等待超时，缓解双任务与并行子任务突发竞争导致的误报超时。 */
  public static final Duration MODEL_GATE_WAIT_TIMEOUT = Duration.ofSeconds(45);

  /** 零输出瞬态故障默认指数退避时长（最多重试 2 次：2 秒、5 秒）。 */
  private static final List<Duration> DEFAULT_TRANSIENT_RETRY_BACKOFFS =
      List.of(Duration.ofSeconds(2), Duration.ofSeconds(5));

  /** 允许在零输出前自动重试的瞬态 HTTP 状态码集合。 */
  private static final Set<Integer> RETRYABLE_HTTP_STATUSES = Set.of(429, 502, 503, 524);

  /** 请求选择和预算事务。 */
  private final TaskModelSelections selections;

  /** 不可变绑定的模型构造入口。 */
  private final AgentModelFactory factory;

  /** 当前运行租约。 */
  private final RunLease lease;

  /** 只投影允许恢复的旧只读结果。 */
  private final ToolResultProjection projection;

  /** 此次任务受理快照是否包含结果读取工具。 */
  private final boolean readerAuthorized;

  /** 子模型仅计费，不改写父模型在途状态。 */
  private final boolean delegated;

  /** 仅在当前运行内保存恢复指令和只读调用指纹。 */
  private final AtomicReference<RecoveryRequest> recovery = new AtomicReference<>();

  /**
   * 只读工具返回后，下一次请求仍可复用同一编辑目标和指令。
   *
   * @param policy 已核实的目标与工具范围，通用恢复时为空
   * @param instruction 本次出站请求使用的临时反馈
   * @param readOnlyTools 当前工具实例实际声明为只读的工具名
   * @param lookupRounds 本次恢复已完成的只读查询批数
   * @param lookupsById 稳定查询的调用 ID 与参数指纹，用来核对成功回执
   */
  private record RecoveryRequest(
      RecoveryToolPolicy policy,
      String instruction,
      Set<String> readOnlyTools,
      int lookupRounds,
      Map<String, String> lookupsById) {
    /** 恢复时最多连续三批只读定位，再交还给用户决定。 */
    private static final int MAX_LOOKUP_ROUNDS = 3;

    /** 纯查询之间工作区文件和冻结材料保持稳定；外部查询可随时间变化。 */
    private static final Set<String> STABLE_READS =
        Set.of(
            AgentToolNames.LIST_FILES,
            AgentToolNames.GLOB_FILES,
            AgentToolNames.GREP_FILES,
            AgentToolNames.READ_FILE,
            AgentToolNames.READ_BLOCK_SOURCE,
            AgentToolNames.READ_EXECUTION_RESULT);

    List<Msg> withInstruction(List<Msg> history) {
      List<Msg> messages = new ArrayList<>(history);
      Msg feedback = Msg.builder().role(MsgRole.SYSTEM).textContent(instruction).build();
      messages.add(feedback);
      return messages;
    }

    RecoveryRequest afterLookups(List<ToolUseBlock> calls, List<Msg> history) {
      if (calls.isEmpty()) {
        return null;
      }
      if (calls.stream().anyMatch(call -> !readOnlyTools.contains(call.getName()))) {
        if (calls.size() != 1 || repeatsConfirmedAction(calls.getFirst(), history)) {
          throw new IncompleteModelOutputException(Reason.RECOVERY_NO_PROGRESS, true);
        }
        return null;
      }
      if (lookupRounds >= MAX_LOOKUP_ROUNDS) {
        throw new IncompleteModelOutputException(Reason.RECOVERY_NO_PROGRESS, true);
      }
      Map<String, String> next = new HashMap<>(lookupsById);
      Set<String> prior = new HashSet<>();
      for (Msg message : history) {
        for (ToolResultBlock result : message.getContentBlocks(ToolResultBlock.class)) {
          String key = result.getId() == null ? null : lookupsById.get(result.getId());
          if (key != null && RecoveryToolPolicy.confirmed(result)) {
            prior.add(key);
          }
        }
      }
      boolean allRepeated = true;
      for (ToolUseBlock call : calls) {
        if (!STABLE_READS.contains(call.getName())
            || call.getId() == null
            || call.getInput() == null) {
          allRepeated = false;
          continue;
        }
        String key =
            ContentDigests.sha256(
                JsonUtils.toCanonicalJson(List.of(call.getName(), call.getInput())));
        next.put(call.getId(), key);
        allRepeated &= prior.contains(key);
      }
      if (allRepeated) {
        throw new IncompleteModelOutputException(Reason.RECOVERY_NO_PROGRESS, true);
      }
      return new RecoveryRequest(
          policy, instruction, readOnlyTools, lookupRounds + 1, Map.copyOf(next));
    }

    private static boolean repeatsConfirmedAction(ToolUseBlock next, List<Msg> history) {
      Set<String> matchingCalls = new HashSet<>();
      for (Msg message : history) {
        for (ToolUseBlock previous : message.getContentBlocks(ToolUseBlock.class)) {
          if (previous.getId() != null && repeatsAction(next, previous)) {
            matchingCalls.add(previous.getId());
          }
        }
        for (ToolResultBlock receipt : message.getContentBlocks(ToolResultBlock.class)) {
          if (matchingCalls.contains(receipt.getId()) && RecoveryToolPolicy.confirmed(receipt)) {
            return true;
          }
        }
      }
      return false;
    }

    private static boolean repeatsAction(ToolUseBlock next, ToolUseBlock previous) {
      if (next.getInput() == null || previous.getInput() == null) {
        return false;
      }
      if (AgentToolNames.WRITE_FILE.equals(next.getName())
          && (AgentToolNames.WRITE_FILE.equals(previous.getName())
              || AgentToolNames.EDIT_FILE.equals(previous.getName()))
          && next.getInput().get(PATH) instanceof String path
          && previous.getInput().get(PATH) instanceof String priorPath) {
        String target = RecoveryToolPolicy.editablePath(path);
        return target != null && target.equals(RecoveryToolPolicy.editablePath(priorPath));
      }
      return next.getName().equals(previous.getName())
          && next.getInput().equals(previous.getInput());
    }
  }

  public void recoverNextRequest(
      RecoveryToolPolicy policy, String instruction, Set<String> readOnlyTools) {
    recovery.set(new RecoveryRequest(policy, instruction, Set.copyOf(readOnlyTools), 0, Map.of()));
  }

  /** 应用共享的模型请求准入。 */
  private AgentModelGate modelGate;

  /** 可选 Langfuse OTel 追踪门面，默认关闭态 no-op。 */
  private AgentTracer tracer = AgentTracer.noop();

  /** 主 Harness 挂载 ContextCompactionMiddleware 时置为 true，超窗抛出可恢复异常。 */
  private volatile boolean overflowRecoveryEnabled;

  /** 是否专用于任务内 L2 上下文摘要压缩（自动对齐低推理强度并保留 Gemini 空值约束）。 */
  private volatile boolean compaction;

  /** 当前运行取消状态检查回调，供零输出瞬态重试确认任务未中止。 */
  private volatile BooleanSupplier keepRunning = () -> true;

  /** 零输出瞬态故障重试退避时长序列，默认 2 秒与 5 秒，测试可覆写以秒级验证。 */
  private volatile List<Duration> transientRetryBackoffs = DEFAULT_TRANSIENT_RETRY_BACKOFFS;

  public void setModelGate(AgentModelGate modelGate) {
    this.modelGate = modelGate;
  }

  /**
   * 绑定当前运行控制器的活跃状态回调。
   *
   * @param keepRunning 活跃检查回调，为空时默认视为活跃
   */
  public void setKeepRunning(BooleanSupplier keepRunning) {
    this.keepRunning = keepRunning == null ? () -> true : keepRunning;
  }

  /**
   * 覆写零输出瞬态故障重试退避时长列表（主要供确定性单测缩短等待时长）。
   *
   * @param backoffs 每次重试前的退避时长，为空列表表示禁用重试
   */
  public void setTransientRetryBackoffs(List<Duration> backoffs) {
    this.transientRetryBackoffs = backoffs == null ? List.of() : List.copyOf(backoffs);
  }

  /**
   * 绑定模型生成调用的 Langfuse 追踪门面。
   *
   * @param tracer 追踪门面，为空时回退 no-op
   */
  public void setTracer(AgentTracer tracer) {
    this.tracer = tracer == null ? AgentTracer.noop() : tracer;
  }

  /** 允许将上下文超窗映射为内部可恢复异常，供 ContextCompactionMiddleware 执行应急压缩重试。 */
  public void enableOverflowRecovery() {
    this.overflowRecoveryEnabled = true;
  }

  /**
   * 返回当前模型绑定的 L1 工具结果投影器。
   *
   * @return 工具结果投影器，未配置时为 null
   */
  public ToolResultProjection projection() {
    return projection;
  }

  /**
   * 返回本次任务是否已授权使用结果读取工具。
   *
   * @return 允许执行结果投影折叠时返回 true
   */
  public boolean isReaderAuthorized() {
    return readerAuthorized;
  }

  /**
   * 读取当前会话绑定模型的实时模型名与窗口选项，缺失时回退到任务初始执行选项。
   *
   * @param fallback 策略冻结的默认执行选项
   * @return 不可变窗口解析输入
   */
  public ModelWindowSpec resolveWindowSpec(ModelExecutionOptions fallback) {
    ModelExecutionOptions defaultOptions =
        fallback == null ? ModelExecutionOptions.defaults() : fallback;
    Optional<ModelProfileView> current = selections.currentProfile(lease);
    if (current.isEmpty()) {
      return new ModelWindowSpec(null, defaultOptions);
    }
    ModelProfileView profile = current.get();
    ModelExecutionOptions fallbackOptions =
        profile.options() == null ? defaultOptions : profile.options();
    ModelExecutionOptions options =
        selections.currentEffectiveOptions(lease).orElse(fallbackOptions);
    return new ModelWindowSpec(profile.modelName(), options, profile.effectiveSupportedEfforts());
  }

  public SelectedTaskModel(
      TaskModelSelections selections, AgentModelFactory factory, RunLease lease) {
    this(selections, factory, lease, null, false);
  }

  public SelectedTaskModel(
      TaskModelSelections selections,
      AgentModelFactory factory,
      RunLease lease,
      ToolResultProjection projection,
      boolean readerAuthorized) {
    this(selections, factory, lease, projection, readerAuthorized, false);
  }

  public SelectedTaskModel forDelegation() {
    return forDelegation(projection, readerAuthorized);
  }

  /**
   * 为当前运行内的只读子 Agent 构造共享父预算的模型实例；仅当子工具箱包含结果读取工具时开启历史只读折叠。
   *
   * @param childProjection 子任务使用的只读结果投影器，为空时禁用折叠
   * @param childReaderAuthorized 子工具箱是否已装配 {@code read_execution_result}
   * @return 计入父预算且不覆盖父流状态的派生模型实例
   */
  public SelectedTaskModel forDelegation(
      ToolResultProjection childProjection, boolean childReaderAuthorized) {
    SelectedTaskModel child =
        new SelectedTaskModel(
            selections, factory, lease, childProjection, childReaderAuthorized, true);
    child.setModelGate(modelGate);
    child.setTracer(tracer);
    child.setKeepRunning(keepRunning);
    child.setTransientRetryBackoffs(transientRetryBackoffs);
    return child;
  }

  /**
   * 复用当前模型的只读结果投影器为子 Agent 构造派生模型实例。
   *
   * @param childReaderAuthorized 子工具箱是否已装配 {@code read_execution_result}
   * @return 计入父预算且按需启用只读折叠的派生模型实例
   */
  public SelectedTaskModel forDelegation(boolean childReaderAuthorized) {
    return forDelegation(projection, childReaderAuthorized);
  }

  /**
   * 为任务内 L2 上下文自动摘要压缩构造独立记账的派生模型实例；走共享模型门禁与父预算，
   * 不覆盖父在途投影、不推进主回答流，也不参与截断恢复或递归超窗恢复。
   *
   * @return 专用于上下文摘要生成的派生模型实例
   */
  public SelectedTaskModel forCompaction() {
    SelectedTaskModel compactionModel =
        new SelectedTaskModel(selections, factory, lease, null, false, true);
    compactionModel.setModelGate(modelGate);
    compactionModel.setTracer(tracer);
    compactionModel.setKeepRunning(keepRunning);
    compactionModel.setTransientRetryBackoffs(transientRetryBackoffs);
    compactionModel.compaction = true;
    return compactionModel;
  }

  @Override
  public Flux<ChatResponse> stream(
      List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
    Flux<ChatResponse> request =
        Flux.defer(
            () -> {
              RecoveryRequest retry = recovery.getAndSet(null);
              List<ToolSchema> schemas =
                  retry == null || retry.policy() == null ? tools : retry.policy().schemas(tools);
              boolean canRead =
                  readerAuthorized
                      && projection != null
                      && schemas != null
                      && schemas.stream()
                          .anyMatch(tool -> ResultReadTool.NAME.equals(tool.getName()));
              List<Msg> projected =
                  canRead ? projection.project(lease, messages, true, delegated) : messages;
              List<Msg> requestMessages =
                  retry == null ? projected : retry.withInstruction(projected);
              boolean images =
                  requestMessages.stream()
                      .flatMap(message -> message.getContent().stream())
                      .anyMatch(this::containsImage);
              return executeWithTransientRetry(requestMessages, schemas, options, images, retry, 0);
            });
    if (modelGate == null) {
      return Flux.error(new IllegalStateException("Shared model gate is required"));
    }
    Mono<AgentModelGate.Permit> permitAcquisition =
        modelGate
            .acquire()
            .timeout(MODEL_GATE_WAIT_TIMEOUT)
            .onErrorMap(TimeoutException.class, ModelGateTimeoutException::new);
    return Flux.usingWhen(
        permitAcquisition,
        permit -> request,
        permit -> Mono.fromRunnable(permit::close),
        (permit, error) -> Mono.fromRunnable(permit::close),
        permit -> Mono.fromRunnable(permit::close));
  }

  private void finishRequest(String requestId) {
    try {
      selections.endRequest(lease, requestId);
    } catch (BusinessException lost) {
      if (lost.getCode() != ErrorCode.AGENT_LEASE_LOST
          && lost.getCode() != ErrorCode.UNAUTHENTICATED) {
        throw lost;
      }
      log.debug(
          "Skipped model request cleanup after lease or session loss: taskId={}, requestId={},"
              + " errorCode={}",
          lease.taskId(),
          requestId,
          lost.getCode().getCode());
    }
  }

  private Flux<ChatResponse> executeWithTransientRetry(
      List<Msg> requestMessages,
      List<ToolSchema> schemas,
      GenerateOptions options,
      boolean images,
      RecoveryRequest retry,
      int attempt) {
    return Flux.defer(
        () -> {
          // 1. 每次尝试申请全新 requestId 与不可变请求绑定，绝不复用失败的观测或追踪 Span。
          String requestId = UUID.randomUUID().toString();
          ModelRequestBinding binding =
              delegated
                  ? selections.beginDelegatedRequest(lease, requestId)
                  : selections.beginRequest(lease, requestId, images);
          if (!binding.dispatchAllowed()) {
            return Flux.error(new IllegalStateException("Model request already dispatched"));
          }
          AtomicBoolean emittedAnyChunk = new AtomicBoolean(false);
          AtomicBoolean finished = new AtomicBoolean(false);
          AtomicReference<Throwable> rawFailure = new AtomicReference<>();
          Runnable finishOnce =
              () -> {
                if (!delegated && finished.compareAndSet(false, true)) {
                  finishRequest(binding.requestId());
                }
              };
          // 2. 先在出错前通过 doOnError 释放旧 requestId，确保重试申请新绑定前已解除在途占位。
          Flux<ChatResponse> singleAttempt =
              Flux.defer(
                      () -> dispatch(binding, requestMessages, schemas, options, retry, rawFailure))
                  .doOnNext(chunk -> emittedAnyChunk.set(true))
                  .onErrorMap(this::classifyContextError)
                  .doOnError(ignored -> finishOnce.run())
                  .doFinally(signal -> finishOnce.run());
          return singleAttempt.onErrorResume(
              error -> {
                if (!canRetryZeroOutputFailure(
                    attempt, emittedAnyChunk.get(), rawFailure.get(), error, binding)) {
                  return Flux.error(error);
                }
                Duration delay = transientRetryBackoffs.get(attempt);
                log.warn(
                    "Agent 模型零输出遇到瞬态故障准备重试：taskId={}, runId={}, previousRequestId={},"
                        + " nextAttempt={}, delayMs={}",
                    lease.taskId(),
                    lease.runId(),
                    binding.requestId(),
                    attempt + 1,
                    delay.toMillis());
                Mono<Long> wait =
                    delay.isZero() || delay.isNegative() ? Mono.just(0L) : Mono.delay(delay);
                return wait.thenMany(
                    Flux.defer(
                        () ->
                            executeWithTransientRetry(
                                requestMessages, schemas, options, images, retry, attempt + 1)));
              });
        });
  }

  private boolean canRetryZeroOutputFailure(
      int attempt,
      boolean emittedAnyChunk,
      Throwable rawError,
      Throwable mappedError,
      ModelRequestBinding binding) {
    List<Duration> backoffs = transientRetryBackoffs;
    if (emittedAnyChunk || attempt >= backoffs.size() || !keepRunning.getAsBoolean()) {
      return false;
    }
    Duration delay = backoffs.get(attempt);
    if (binding.remaining() == null
        || binding.remaining().modelRequests() <= 1
        || binding.remaining().activeMillis() <= delay.toMillis()) {
      return false;
    }
    return isTransientZeroOutputError(rawError == null ? mappedError : rawError);
  }

  private static boolean isTransientZeroOutputError(Throwable error) {
    if (error == null) {
      return false;
    }
    boolean transientMatch = false;
    Throwable cause = error;
    for (int depth = 0; cause != null && depth < 16; depth++) {
      if (cause instanceof CancellationException
          || cause instanceof InterruptedException
          || cause instanceof BusinessException
          || cause instanceof ContextWindowOverflowException) {
        return false;
      }
      Integer status = providerStatus(cause);
      if ((status != null && RETRYABLE_HTTP_STATUSES.contains(status))
          || cause instanceof SocketTimeoutException
          || cause instanceof IOException
          || cause instanceof GenAiIOException
          || cause instanceof OpenAIIoException) {
        transientMatch = true;
      }
      if (cause.getCause() == cause) {
        break;
      }
      cause = cause.getCause();
    }
    return transientMatch;
  }

  private Flux<ChatResponse> dispatch(
      ModelRequestBinding binding,
      List<Msg> messages,
      List<ToolSchema> tools,
      GenerateOptions options,
      RecoveryRequest retry,
      AtomicReference<Throwable> rawFailure) {
    if (binding.options() == null || binding.remaining() == null) {
      throw new IllegalStateException("Current request policy binding is required");
    }
    ModelRequestObservation observation =
        new ModelRequestObservation(
            binding,
            usage -> {
              if (delegated) {
                selections.settleDelegated(lease, binding.requestId(), usage);
              } else {
                selections.settle(lease, binding.requestId(), usage);
              }
            });
    Model model = factory.createBound(binding, observation);
    Set<String> responseIds = new HashSet<>();
    Set<Object> reasoningItems = new HashSet<>();
    List<Msg> safeHistory = safeHistory(messages, binding);
    int window =
        ModelContextWindows.hardWindow(
            model.getModelName(), binding.options(), model.getContextWindowSize());
    if (window > 0
        && safeHistory.stream()
            .flatMap(message -> message.getContent().stream())
            .allMatch(this::textEstimable)) {
      int schemaEstimate =
          tools == null ? 0 : (int) Math.ceil(JsonUtils.toJson(tools).length() / 2.5);
      if ((long) TokenCounterUtil.calculateToken(safeHistory) + schemaEstimate > window) {
        throw overflowException("precheck_window_exceeded", null);
      }
    }
    ModelExecutionOptions selected = binding.options();
    Duration total = selected.requestDeadline(binding.remaining().activeMillis());
    Duration idle = selected.idleDeadline(binding.remaining().activeMillis());
    RecoveryToolPolicy policy = retry == null ? null : retry.policy();
    GenerateOptions effective =
        requestOptions(options, binding, total, policy == null ? null : policy.toolChoice(tools));
    Flux<ChatResponse> provider =
        Flux.defer(() -> model.stream(safeHistory, tools, effective))
            .doOnNext(observation::acceptResponse);
    boolean gemini = model instanceof GeminiChatModel;
    if (gemini || model instanceof OpenAIResponsesChatModel) {
      provider = requireProviderTerminal(provider, gemini);
    }
    if (retry != null) {
      provider = trackRecovery(provider, retry, tools, messages, binding.requestId());
    }
    Flux<ChatResponse> observed =
        ModelDeadlines.enforce(provider, total, idle)
            .doOnError(
                error -> {
                  rawFailure.compareAndSet(null, error);
                  recordStreamFailure(binding, error);
                })
            .onErrorMap(this::classifyTransportError)
            .map(part -> tagReasoningSource(binding, part))
            .doOnNext(part -> observe(binding, part, responseIds, reasoningItems, model))
            .doOnComplete(observation::complete)
            .doOnError(observation::fail)
            .doOnCancel(observation::cancel);
    if (!tracer.isEnabled()) {
      return observed;
    }
    return tracer.traceModelStream(
        buildTraceContext(binding, model, observation), safeHistory, tools, effective, observed);
  }

  private ModelCallTraceContext buildTraceContext(
      ModelRequestBinding binding, Model model, ModelRequestObservation observation) {
    String modelName = observation.rawRequestedModel();
    if (modelName == null || modelName.isBlank()) {
      modelName = model.getModelName();
    }
    if ((modelName == null || modelName.isBlank()) && binding.model() != null) {
      modelName = binding.model().name();
    }
    String apiStyle =
        observation.transport() != null
            ? observation.transport()
            : binding.model() == null ? null : binding.model().apiStyle();
    Map<String, Object> metadata = new HashMap<>();
    metadata.put("task_id", lease.taskId());
    metadata.put("run_id", lease.runId());
    metadata.put("delegated", delegated);
    metadata.put("compaction", compaction);
    return ModelCallTraceContext.builder()
        .modelName(modelName)
        .apiStyle(apiStyle)
        .requestId(binding.requestId())
        .responseModelSupplier(observation::rawResponseModel)
        .usageSupplier(observation::tokenBreakdown)
        .metadata(metadata)
        .build();
  }

  private Flux<ChatResponse> trackRecovery(
      Flux<ChatResponse> provider,
      RecoveryRequest retry,
      List<ToolSchema> tools,
      List<Msg> messages,
      String requestId) {
    ToolCallsAccumulator calls = new ToolCallsAccumulator();
    return provider
        .doOnNext(
            part -> {
              if (part.getContent() != null) {
                for (ContentBlock block : part.getContent()) {
                  if (block instanceof ToolUseBlock call) {
                    calls.add(call);
                  }
                }
              }
            })
        .concatWith(
            Mono.fromRunnable(
                () -> {
                  List<ToolUseBlock> completed = calls.buildAllToolCalls();
                  if (retry.policy() != null) {
                    retry.policy().validate(completed, tools);
                  }
                  RecoveryRequest retained = retry.afterLookups(completed, messages);
                  if (retained != null) {
                    recovery.set(retained);
                    log.info(
                        "Agent 截断恢复保留至查询后：taskId={}, runId={}, requestId={}, mode={}",
                        lease.taskId(),
                        lease.runId(),
                        requestId,
                        retry.policy() == null ? "tool_replan" : retry.policy().mode());
                  }
                }));
  }

  private Flux<ChatResponse> requireProviderTerminal(Flux<ChatResponse> provider, boolean gemini) {
    AtomicBoolean toolOutput = new AtomicBoolean();
    AtomicBoolean completed = new AtomicBoolean();
    ToolCallsAccumulator calls = new ToolCallsAccumulator();
    return provider
        .map(
            part -> {
              boolean hasContent = part.getContent() != null && !part.getContent().isEmpty();
              if (completed.get() && (hasContent || part.getFinishReason() != null)) {
                throw new IncompleteModelOutputException(Reason.PROVIDER_INCOMPLETE);
              }
              if (part.getContent() != null) {
                for (ContentBlock block : part.getContent()) {
                  if (block instanceof ToolUseBlock call) {
                    toolOutput.set(true);
                    calls.add(call);
                  }
                }
              }
              ChatResponse validated = part;
              try {
                if (gemini) {
                  validated = StructuredModelOutput.geminiResponse(part, toolOutput.get());
                } else {
                  StructuredModelOutput.validateResponsesFinish(part, toolOutput.get());
                }
              } catch (IncompleteModelOutputException incomplete) {
                if (incomplete.getReason() == Reason.MAX_TOKENS && toolOutput.get()) {
                  identifyInterruptedTool(incomplete, calls.buildAllToolCalls());
                }
                throw incomplete;
              }
              if (part.getFinishReason() != null) {
                completed.set(true);
              }
              return validated;
            })
        // AgentScope finalizes accumulated tool calls only after normal Flux completion.
        // An EOF, even following complete argument JSON, cannot grant permission to dispatch.
        .concatWith(
            Mono.defer(
                () ->
                    completed.get()
                        ? Mono.empty()
                        : Mono.error(
                            new IncompleteModelOutputException(
                                Reason.MISSING_TERMINAL, toolOutput.get()))));
  }

  private static void identifyInterruptedTool(
      IncompleteModelOutputException failure, List<ToolUseBlock> calls) {
    if (calls.size() != 1) {
      return;
    }
    ToolUseBlock call = calls.getFirst();
    if (call.getName() == null || call.getName().isBlank()) {
      return;
    }
    Map<String, Object> input = call.getInput();
    String path =
        !call.hasMalformedArguments() && input != null && input.get(PATH) instanceof String text
            ? text
            : null;
    failure.identifyInterruptedTool(call.getName(), path);
  }

  private Throwable classifyTransportError(Throwable error) {
    Reason reason = null;
    Throwable cause = error;
    for (int depth = 0; cause != null && depth < 16; depth++, cause = cause.getCause()) {
      if (cause instanceof InterruptedException || cause instanceof CancellationException) {
        return error;
      }
      Integer status = providerStatus(cause);
      if (cause instanceof TimeoutException
          || cause instanceof SocketTimeoutException
          || cause instanceof HttpTimeoutException
          || (status != null && (status == 408 || status == 504 || status == 524))) {
        reason = Reason.REQUEST_TIMEOUT;
      } else if (reason == null
          && (cause instanceof IOException
              || cause instanceof GenAiIOException
              || cause instanceof OpenAIIoException)) {
        reason = Reason.TRANSPORT_INTERRUPTED;
      }
    }
    return reason == null ? error : new IncompleteModelOutputException(reason);
  }

  private static Integer providerStatus(Throwable error) {
    return switch (error) {
      case ApiException google -> google.code();
      case OpenAIServiceException openai -> openai.statusCode();
      case ModelHttpException model -> model.getStatusCode();
      default -> null;
    };
  }

  private void recordStreamFailure(ModelRequestBinding binding, Throwable failure) {
    String transport = binding.model() == null ? null : binding.model().apiStyle();
    if (failure instanceof CancellationException
        || (!"gemini".equals(transport) && !"responses".equals(transport))) {
      return;
    }
    Integer httpStatus = null;
    IncompleteModelOutputException.Reason termination = null;
    Throwable cause = failure;
    for (int depth = 0; cause != null && depth < 8; depth++, cause = cause.getCause()) {
      if (cause instanceof IncompleteModelOutputException incomplete) {
        termination = incomplete.getReason();
      } else if (httpStatus == null) {
        httpStatus = providerStatus(cause);
      }
      if (cause.getCause() == cause) {
        break;
      }
    }
    // SDK 异常正文可携带请求、响应或鉴权信息，只提取固定枚举和数字状态。
    log.warn(
        "Agent 模型流异常：taskId={}, runId={}, requestId={}, transport={}, cause={}, httpStatus={}, termination={}",
        lease.taskId(),
        lease.runId(),
        binding.requestId(),
        transport,
        failure.getClass().getSimpleName(),
        httpStatus,
        termination);
  }

  private Throwable classifyContextError(Throwable error) {
    if (error instanceof BusinessException) {
      return error;
    }
    if (ContextOverflowDetector.isContextOverflow(error)) {
      if (overflowRecoveryEnabled
          && !delegated
          && error instanceof ContextWindowOverflowException) {
        return error;
      }
      return overflowException("provider_overflow", error);
    }
    return error;
  }

  private RuntimeException overflowException(String reason, Throwable cause) {
    if (overflowRecoveryEnabled && !delegated) {
      return new ContextWindowOverflowException(reason, cause);
    }
    return new BusinessException(ErrorCode.AGENT_SCOPE_REQUIRED);
  }

  private boolean textEstimable(ContentBlock block) {
    if (block instanceof TextBlock
        || block instanceof ThinkingBlock
        || block instanceof ToolUseBlock) {
      return true;
    }
    if (block instanceof ToolResultBlock result) {
      return result.getOutput().stream().allMatch(this::textEstimable);
    }
    return false;
  }

  private List<Msg> safeHistory(List<Msg> messages, ModelRequestBinding binding) {
    return messages.stream()
        .map(message -> safeMessage(message, binding))
        .filter(message -> !message.getContent().isEmpty())
        .toList();
  }

  private Msg safeMessage(Msg message, ModelRequestBinding binding) {
    List<ContentBlock> content = new ArrayList<>();
    boolean changed = false;
    for (ContentBlock block : message.getContent()) {
      if (block instanceof ThinkingBlock thinking
          && !(ModelStreamSupport.isReplayableThinking(thinking)
              && (sameSource(binding, thinking)
                  || selections.allowsPrivateContext(
                      lease, binding, PRIVATE_REASONING, privateReasoning(thinking))))) {
        changed = true;
        continue;
      }
      ContentBlock safe = safeToolCall(binding, block);
      changed |= safe != block;
      content.add(safe);
    }
    return changed ? message.withContent(content) : message;
  }

  private ContentBlock safeToolCall(ModelRequestBinding binding, ContentBlock block) {
    if (!(block instanceof ToolUseBlock tool) || !GeminiToolSignature.present(tool)) {
      return block;
    }
    Map<String, String> signature = GeminiToolSignature.identity(tool);
    if (signature != null
        && selections.allowsPrivateContext(lease, binding, PRIVATE_REASONING, signature)) {
      return tool;
    }
    return GeminiToolSignature.strip(tool);
  }

  private boolean containsImage(ContentBlock block) {
    if (block instanceof ImageBlock || block instanceof DataBlock) {
      return true;
    }
    return block instanceof ToolResultBlock result
        && result.getOutput() != null
        && result.getOutput().stream().anyMatch(this::containsImage);
  }

  private GenerateOptions requestOptions(
      GenerateOptions original,
      ModelRequestBinding binding,
      Duration deadline,
      ToolChoice recoveryChoice) {
    ExecutionConfig execution = ExecutionConfig.builder().maxAttempts(1).timeout(deadline).build();
    int maxTokens =
        original != null && original.getMaxTokens() != null && original.getMaxTokens() > 0
            ? Math.min(binding.options().maxOutputTokens(), original.getMaxTokens())
            : binding.options().maxOutputTokens();
    String effectiveEffort =
        effectiveReasoningEffort(binding.options().reasoningEffort(), original);
    GenerateOptions.Builder options =
        GenerateOptions.builder()
            .maxTokens(maxTokens)
            .reasoningEffort(effectiveEffort)
            .executionConfig(execution);
    if (original == null) {
      return options.toolChoice(recoveryChoice).build();
    }
    Map<String, Object> body =
        original.getAdditionalBodyParams() == null
            ? new HashMap<>()
            : new HashMap<>(original.getAdditionalBodyParams());
    Object previous = body.get("previous_response_id");
    if (previous != null
        && !selections.allowsPrivateContext(lease, binding, "response", previous)) {
      body.remove("previous_response_id");
    }
    body.remove("encrypted_content");
    return options
        .temperature(original.getTemperature())
        .topP(original.getTopP())
        .frequencyPenalty(original.getFrequencyPenalty())
        .presencePenalty(original.getPresencePenalty())
        .thinkingBudget(original.getThinkingBudget())
        .toolChoice(recoveryChoice == null ? original.getToolChoice() : recoveryChoice)
        .topK(original.getTopK())
        .seed(original.getSeed())
        .cacheControl(original.getCacheControl())
        .parallelToolCalls(original.getParallelToolCalls())
        .responseFormat(original.getResponseFormat())
        .additionalBodyParams(body)
        .build();
  }

  private String effectiveReasoningEffort(String boundEffort, GenerateOptions original) {
    if (boundEffort == null) {
      return null;
    }
    if (compaction) {
      if (original != null && original.getReasoningEffort() != null) {
        return original.getReasoningEffort();
      }
      List<String> supportedEfforts =
          selections
              .currentProfile(lease)
              .map(ModelProfileView::effectiveSupportedEfforts)
              .orElse(List.of());
      return ModelReasoningEffortPolicy.compactionEffort(boundEffort, supportedEfforts);
    }
    return boundEffort;
  }

  private boolean sameSource(ModelRequestBinding binding, ThinkingBlock block) {
    return binding.contextSource() != null
        && block.getMetadata() != null
        && binding.contextSource().equals(block.getMetadata().get("dontskb.private_source"));
  }

  private ChatResponse tagReasoningSource(ModelRequestBinding binding, ChatResponse part) {
    if (binding.contextSource() == null || part.getContent() == null) {
      return part;
    }
    List<ContentBlock> content =
        part.getContent().stream()
            .map(
                block -> {
                  if (!(block instanceof ThinkingBlock thinking)) {
                    return block;
                  }
                  Map<String, Object> metadata =
                      thinking.getMetadata() == null
                          ? new HashMap<>()
                          : new HashMap<>(thinking.getMetadata());
                  metadata.put("dontskb.private_source", binding.contextSource());
                  return (ContentBlock)
                      ThinkingBlock.builder()
                          .thinking(thinking.getThinking())
                          .metadata(metadata)
                          .build();
                })
            .toList();
    return new ChatResponse(
        part.getId(), content, part.getUsage(), part.getMetadata(), part.getFinishReason());
  }

  private Object privateReasoning(ThinkingBlock block) {
    if (block.getMetadata() != null) {
      Object encrypted = block.getMetadata().get(ModelStreamSupport.MD_REASONING_ENCRYPTED_CONTENT);
      if (encrypted != null) {
        return encrypted;
      }
    }
    return block;
  }

  private void observe(
      ModelRequestBinding binding,
      ChatResponse part,
      Set<String> responseIds,
      Set<Object> reasoningItems,
      Model model) {
    if (!(model instanceof GeminiChatModel) && !(model instanceof OpenAIResponsesChatModel)) {
      selections.settle(lease, binding.requestId(), toModelUsage(part.getUsage()));
    }
    if (part.getContent() != null) {
      for (ContentBlock block : part.getContent()) {
        if (block instanceof ToolUseBlock tool && GeminiToolSignature.present(tool)) {
          Map<String, String> signature = GeminiToolSignature.identity(tool);
          if (signature != null && reasoningItems.add(signature)) {
            selections.rememberPrivateContext(lease, binding, PRIVATE_REASONING, signature);
          }
        }
      }
    }
    if (part.getFinishReason() == null) {
      return;
    }
    if (part.getId() != null && responseIds.add(part.getId())) {
      selections.rememberPrivateContext(lease, binding, "response", part.getId());
    }
    if (part.getContent() == null) {
      return;
    }
    for (ContentBlock block : part.getContent()) {
      if (block instanceof ThinkingBlock thinking) {
        Object value = privateReasoning(thinking);
        if (reasoningItems.add(value)) {
          selections.rememberPrivateContext(lease, binding, PRIVATE_REASONING, value);
        }
      }
    }
  }

  /** 将 AgentScope 框架用量对象翻译为应用层与框架解耦的 ModelTokenUsage。 */
  private static ModelTokenUsage toModelUsage(ChatUsage usage) {
    if (usage == null) {
      return null;
    }
    return new ModelTokenUsage(
        usage.getInputTokens(), usage.getOutputTokens(), usage.getCachedTokens());
  }

  @Override
  public String getModelName() {
    return "selected-task-model";
  }
}
