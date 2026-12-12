package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.ModelDeadlines;
import com.donts.backend.agent.infrastructure.engine.model.TaskModelStreamGuard.FailureDiagnostics;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.agent.infrastructure.execution.task.ModelGateTimeoutException;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Msg;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.extensions.model.gemini.GeminiChatModel;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import io.agentscope.harness.agent.memory.compaction.TokenCounterUtil;
import java.time.Duration;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import lombok.extern.slf4j.Slf4j;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

/**
 * 每次订阅独立提交选择与预算绑定，网络流只使用该次不可变绑定。
 */
@Slf4j
public class SelectedTaskModel implements Model {
  /**
   * 共享模型并发门禁排队等待超时，缓解双任务与并行子任务突发竞争导致的误报超时。
   */
  public static final Duration MODEL_GATE_WAIT_TIMEOUT = Duration.ofSeconds(45);

  /**
   * 零输出瞬态故障默认指数退避时长（最多重试 2 次：2 秒、5 秒）。
   */
  private static final List<Duration> DEFAULT_TRANSIENT_RETRY_BACKOFFS =
      List.of(Duration.ofSeconds(2), Duration.ofSeconds(5));

  /**
   * 请求选择和预算事务。
   */
  private final TaskModelSelections selections;

  /**
   * 不可变绑定的模型构造入口。
   */
  private final AgentModelFactory factory;

  /**
   * 当前运行租约。
   */
  private final RunLease lease;

  /**
   * 子模型仅计费，不改写父模型在途状态。
   */
  private final boolean delegated;

  /**
   * 历史消息净化、选项合并与响应观测协作者。
   */
  private final TaskModelRequestAssembler requestAssembler;

  /**
   * 应用共享的模型请求准入。
   */
  private AgentModelGate modelGate;

  /**
   * 可选 Langfuse OTel 追踪门面，默认关闭态 no-op。
   */
  private AgentTracer tracer = AgentTracer.noop();

  /**
   * 主 Harness 挂载 ContextCompactionMiddleware 时置为 true，超窗抛出可恢复异常。
   */
  private volatile boolean overflowRecoveryEnabled;

  /**
   * 是否专用于任务内 L2 上下文摘要压缩（自动对齐低推理强度并保留 Gemini 空值约束）。
   */
  private volatile boolean compaction;

  /**
   * 当前运行取消状态检查回调，供零输出瞬态重试确认任务未中止。
   */
  private volatile BooleanSupplier keepRunning = () -> true;

  /**
   * 零输出瞬态故障重试退避时长序列，默认 2 秒与 5 秒，测试可覆写以秒级验证。
   */
  private volatile List<Duration> transientRetryBackoffs = DEFAULT_TRANSIENT_RETRY_BACKOFFS;

  /**
   * 构造绑定当前运行租约的主任务模型入口。
   *
   * @param selections 请求选择和预算事务
   * @param factory 不可变绑定的模型构造入口
   * @param lease 当前运行租约
   */
  public SelectedTaskModel(
      TaskModelSelections selections, AgentModelFactory factory, RunLease lease) {
    this(selections, factory, lease, false);
  }

  /**
   * 构造任务模型入口，支持显式标记子任务或派生模型模式。
   *
   * @param selections 请求选择和预算事务
   * @param factory 不可变绑定的模型构造入口
   * @param lease 当前运行租约
   * @param delegated 为 true 时仅计费不改写父模型在途状态
   */
  public SelectedTaskModel(
      TaskModelSelections selections,
      AgentModelFactory factory,
      RunLease lease,
      boolean delegated) {
    this.selections = selections;
    this.factory = factory;
    this.lease = lease;
    this.delegated = delegated;
    this.requestAssembler = new TaskModelRequestAssembler(selections, lease);
  }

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

  /**
   * 允许将上下文超窗映射为内部可恢复异常，供 ContextCompactionMiddleware 执行应急压缩重试。
   */
  public void enableOverflowRecovery() {
    this.overflowRecoveryEnabled = true;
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

  /**
   * 为当前运行内的只读子 Agent 构造共享父预算的模型实例，不改写父流状态。
   *
   * @return 计入父预算的派生模型实例
   */
  public SelectedTaskModel forDelegation() {
    SelectedTaskModel child = new SelectedTaskModel(selections, factory, lease, true);
    child.setModelGate(modelGate);
    child.setTracer(tracer);
    child.setKeepRunning(keepRunning);
    child.setTransientRetryBackoffs(transientRetryBackoffs);
    return child;
  }

  /**
   * 为任务内 L2 上下文自动摘要压缩构造独立记账的派生模型实例；走共享模型门禁与父预算，
   * 不覆盖父在途投影、不推进主回答流，也不参与递归超窗恢复。
   *
   * @return 专用于上下文摘要生成的派生模型实例
   */
  public SelectedTaskModel forCompaction() {
    SelectedTaskModel compactionModel = new SelectedTaskModel(selections, factory, lease, true);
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
              boolean images = requestAssembler.containsImage(messages);
              return executeWithTransientRetry(messages, tools, options, images, 0);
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
              Flux.defer(() -> dispatch(binding, requestMessages, schemas, options, rawFailure))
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
                                requestMessages, schemas, options, images, attempt + 1)));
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
    return TaskModelStreamGuard.isTransientZeroOutputError(
        rawError == null ? mappedError : rawError);
  }

  private Flux<ChatResponse> dispatch(
      ModelRequestBinding binding,
      List<Msg> messages,
      List<ToolSchema> tools,
      GenerateOptions options,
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
    List<Msg> safeHistory = requestAssembler.safeHistory(messages, binding);
    int window =
        ModelContextWindows.hardWindow(
            model.getModelName(), binding.options(), model.getContextWindowSize());
    if (window > 0 && requestAssembler.isTextEstimable(safeHistory)) {
      int schemaEstimate =
          tools == null ? 0 : (int) Math.ceil(JsonUtils.toJson(tools).length() / 2.5);
      if ((long) TokenCounterUtil.calculateToken(safeHistory) + schemaEstimate > window) {
        throw overflowException("precheck_window_exceeded", null);
      }
    }
    ModelExecutionOptions selected = binding.options();
    Duration total = selected.requestDeadline(binding.remaining().activeMillis());
    Duration idle = selected.idleDeadline(binding.remaining().activeMillis());
    GenerateOptions effective =
        requestAssembler.requestOptions(options, binding, total, compaction);
    Flux<ChatResponse> provider = Flux.defer(() -> model.stream(safeHistory, tools, effective));
    if (model instanceof OpenAIResponsesChatModel) {
      // SDK 的 close 会等待 readLine 的锁。只把传输层取消移出控制线程，租约、计量与任务收尾仍同步响应停止。
      provider = provider.cancelOn(Schedulers.boundedElastic());
    }
    provider = provider.doOnNext(observation::acceptResponse);
    boolean gemini = model instanceof GeminiChatModel;
    if (gemini || model instanceof OpenAIResponsesChatModel) {
      provider = TaskModelStreamGuard.requireProviderTerminal(provider, gemini);
    }
    Flux<ChatResponse> observed =
        ModelDeadlines.enforce(provider, total, idle)
            .doOnError(
                error -> {
                  rawFailure.compareAndSet(null, error);
                  recordStreamFailure(binding, error);
                })
            .onErrorMap(TaskModelStreamGuard::classifyTransportError)
            .map(part -> requestAssembler.tagReasoningSource(binding, part))
            .doOnNext(
                part ->
                    requestAssembler.observeResponse(
                        binding, part, responseIds, reasoningItems, model))
            .doOnComplete(observation::complete)
            .doOnError(observation::fail)
            .doOnCancel(observation::cancel);
    if (!tracer.isEnabled()) {
      return observed;
    }
    return tracer.traceModelStream(
        requestAssembler.buildTraceContext(binding, model, observation, delegated, compaction),
        safeHistory,
        tools,
        effective,
        observed);
  }

  private void recordStreamFailure(ModelRequestBinding binding, Throwable failure) {
    String transport = binding.model() == null ? null : binding.model().apiStyle();
    if (failure instanceof CancellationException
        || (!"gemini".equals(transport) && !"responses".equals(transport))) {
      return;
    }
    FailureDiagnostics diagnostics = TaskModelStreamGuard.inspectFailure(failure);
    // SDK 异常正文可携带请求、响应或鉴权信息，只提取固定枚举和数字状态。
    log.warn(
        "Agent 模型流异常：taskId={}, runId={}, requestId={}, transport={}, cause={}, httpStatus={}, termination={}",
        lease.taskId(),
        lease.runId(),
        binding.requestId(),
        transport,
        failure.getClass().getSimpleName(),
        diagnostics.httpStatus(),
        diagnostics.termination());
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

  @Override
  public String getModelName() {
    return "selected-task-model";
  }
}
