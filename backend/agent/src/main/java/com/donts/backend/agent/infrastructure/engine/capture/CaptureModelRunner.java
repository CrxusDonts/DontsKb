package com.donts.backend.agent.infrastructure.engine.capture;

import com.donts.backend.agent.application.capture.CaptureEnrichmentParser;
import com.donts.backend.agent.application.model.dto.ModelCatalogHead;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureWebLookup.ActiveLookup;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.ModelStreamSupport;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.LangfuseAgentMiddleware;
import com.donts.backend.agent.infrastructure.engine.observability.ModelCallTraceContext;
import com.donts.backend.agent.infrastructure.engine.observability.TraceRequest;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentRequest;
import com.donts.backend.capture.api.CaptureAiEnricher.ImageSample;
import com.donts.backend.common.net.OutboundProxyResolver;
import com.openai.errors.OpenAIServiceException;
import io.agentscope.core.ReActAgent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.ExecutionConfig;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ModelHttpException;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.permission.PermissionContextState;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.extensions.model.gemini.GeminiChatModel;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.context.Scope;
import java.net.SocketTimeoutException;
import java.net.http.HttpTimeoutException;
import java.nio.channels.ClosedByInterruptException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import lombok.extern.slf4j.Slf4j;
import reactor.core.publisher.Flux;

/**
 * 收集卡片后台理解的模型解析与执行运行器。
 *
 * <p>负责按账号解析默认模型与凭据、通过 {@link AgentModelFactory} 创建无状态 Responses 模型、在共享截止时间预算内执行温度/工具/视觉多策略回退，
 * 并将上游异常脱敏归类为固定受控错误码。
 */
@Slf4j
final class CaptureModelRunner {
  /**
   * 含温度回退与纯文本视觉降级在内的单次理解总时间预算（小于 120 秒后台租约）。
   */
  static final Duration TOTAL_DEADLINE = Duration.ofSeconds(70);

  /**
   * 单次理解模型请求的超时预算，避免长时间挂起后台理解队列。
   */
  private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(45);

  /**
   * 剩余时间低于该阈值时不再发起新的模型尝试，避免无意义阻塞。
   */
  private static final long MIN_ATTEMPT_BUDGET_MILLIS = 100L;

  /**
   * 阻塞等待无工具模型响应时的额外宽限秒数，给底层 HTTP 超时先落盘的机会。
   */
  private static final long BLOCK_GRACE_SECONDS = 5L;

  /**
   * 默认使用的低采样温度，保证摘要与标签输出稳定。
   */
  private static final double LOW_TEMPERATURE = 0.2;

  /**
   * 模型目录未提供输出选项时的默认输出 token 上限。
   */
  private static final int DEFAULT_MAX_OUTPUT_TOKENS = 4096;

  /**
   * 启用 Tavily 工具时允许的最大 ReAct 推理轮次，防止模型循环调用工具。
   */
  private static final int MAX_TOOL_ITERS = 4;

  /**
   * 包含温度、工具与视觉回退在内的最大模型调用尝试次数。
   */
  private static final int MAX_FALLBACK_ATTEMPTS = 4;

  /**
   * 不发送推理强度的固定选项标识。
   */
  private static final String EFFORT_NONE = "none";

  /**
   * ReActAgent 运行标识名称。
   */
  private static final String AGENT_NAME = "capture-enricher";

  /**
   * Reactor 阻塞读超时异常消息片段。
   */
  private static final String BLOCKING_READ_TIMEOUT_MARKER = "Timeout on blocking read";

  /**
   * 中文不支持能力错误匹配词。
   */
  private static final String UNSUPPORTED_ZH = "不支持";

  /**
   * 凭据解密失败或为空时的受控错误码。
   */
  private static final String ERROR_CREDENTIAL_UNAVAILABLE = "model_credential_unavailable";

  /**
   * 纯图片卡片且模型不支持视觉输入时的受控错误码。
   */
  private static final String ERROR_VISION_UNSUPPORTED = "vision_unsupported";

  /**
   * 模型请求超时时的受控错误码。
   */
  private static final String ERROR_MODEL_TIMEOUT = "model_timeout";

  /**
   * 模型认证或授权失败时的受控错误码。
   */
  private static final String ERROR_MODEL_AUTH_FAILED = "model_auth_failed";

  /**
   * 模型触发速率限制时的受控错误码。
   */
  private static final String ERROR_MODEL_RATE_LIMITED = "model_rate_limited";

  /**
   * 模型服务调用失败时的通用受控错误码。
   */
  private static final String ERROR_MODEL_REQUEST_FAILED = "model_request_failed";

  /**
   * 表示当前模型不支持工具调用的错误关键词列表。
   */
  private static final List<String> TOOL_ERROR_PHRASES =
      List.of(
          "tool_choice",
          "tools are not supported",
          "does not support tool",
          "does not support function",
          "unsupported parameter: 'tools'",
          "unsupported tool",
          "不支持工具",
          "不支持函数调用");

  /**
   * 表示图片能力不受支持的关键词列表。
   */
  private static final List<String> VISION_ERROR_PHRASES =
      List.of(
          "input_image",
          "image_url",
          "image input",
          "does not support image",
          "not support image",
          "images are not supported",
          "unsupported content",
          "multimodal",
          "multi-modal",
          "modality",
          "not a vision",
          "不支持图片",
          "不支持图像",
          "不支持视觉",
          "不支持多模态");

  /**
   * 表示拒绝或不支持能力的常见动词线索。
   */
  private static final List<String> UNSUPPORTED_VERBS =
      List.of("support", "invalid", "unknown", "unrecognized", "unable", "cannot", "disallow");

  /**
   * 账号模型目录与版本配置读取端口。
   */
  private final ModelProfileStore modelProfiles;

  /**
   * 模型凭据解密端口。
   */
  private final ModelCredentials credentials;

  /**
   * 卡片提示词组装器，供单轮和多轮调用生成系统与用户消息。
   */
  private final CaptureEnrichmentParser parser;

  /**
   * 可选联网检索适配器，用于按需构造只读 Tavily 工具集与权限上下文。
   */
  private final CaptureWebLookup webLookup;

  /** 按账号解析模型出站代理。 */
  private final OutboundProxyResolver proxyResolver;

  /** Langfuse OTel 追踪门面。 */
  private final AgentTracer tracer;

  CaptureModelRunner(
      ModelProfileStore modelProfiles,
      ModelCredentials credentials,
      CaptureEnrichmentParser parser,
      CaptureWebLookup webLookup,
      OutboundProxyResolver proxyResolver,
      AgentTracer tracer) {
    this.modelProfiles = modelProfiles;
    this.credentials = credentials;
    this.parser = parser;
    this.webLookup = webLookup;
    this.proxyResolver = proxyResolver;
    this.tracer = tracer == null ? AgentTracer.noop() : tracer;
  }

  /**
   * 解析账号当前可用的默认模型配置与明文 API Key，并判定本次是否可发送图片样本。
   *
   * @param ownerId 可信所属账号标识
   * @param captureId 收集卡片标识（仅用于脱敏日志关联）
   * @param hasImages 卡片请求是否附带图片样本
   * @param hasText 卡片请求是否包含有效文本上下文
   * @return 模型解析结果（跳过、受控失败或就绪）
   */
  ModelResolution resolveModel(
      String ownerId, String captureId, boolean hasImages, boolean hasText) {
    // 1. 查询账号默认模型目录头、启用配置视图与不可变版本配置，缺失或停用时静默跳过。
    Optional<ResolvedDefaultModel> resolvedOpt = resolveDefaultModel(ownerId);
    if (resolvedOpt.isEmpty()) {
      return new ModelResolution.Skipped();
    }
    ModelProfileView profile = resolvedOpt.get().profile();
    ModelConfiguration config = resolvedOpt.get().config();

    // 2. 在解密凭据前先校验显式视觉能力标记：纯图片卡片且显式禁用视觉时直接跳过，避免无谓解密。
    boolean visionExplicitlyDisabled = Boolean.FALSE.equals(profile.supportsVision());
    boolean canUseImages = hasImages && !visionExplicitlyDisabled;
    if (hasImages && visionExplicitlyDisabled && !hasText) {
      return new ModelResolution.Skipped();
    }

    // 3. 解密账号模型凭据，解密失败或明文为空时记录脱敏告警并返回受控错误码。
    String apiKey;
    try {
      String credentialOwner = isBlank(config.ownerId()) ? ownerId : config.ownerId();
      apiKey =
          credentials.decrypt(credentialOwner, config.credentialBinding(), config.credential());
    } catch (RuntimeException failure) {
      log.warn("收集卡片 AI 理解凭据不可用，captureId={}，异常={}", captureId, failure.getClass().getSimpleName());
      return new ModelResolution.Failed(ERROR_CREDENTIAL_UNAVAILABLE);
    }
    if (isBlank(apiKey)) {
      return new ModelResolution.Failed(ERROR_CREDENTIAL_UNAVAILABLE);
    }
    return new ModelResolution.Ready(profile, config, apiKey, canUseImages);
  }

  /**
   * 在共享截止时间内执行模型调用，按上游错误特征自动完成温度、工具调用与纯文本视觉降级回退。
   *
   * @param request 收集卡片理解请求
   * @param readyModel 已解析的模型配置与凭据
   * @param hasText 卡片是否具备文本上下文（决定视觉不受支持时能否降级纯文本）
   * @param initialLookup 可选 Tavily 联网连接快照
   * @param totalDeadline 本次理解的共享总超时预算
   * @return 原始模型输出或归类后的受控失败码
   */
  RunOutcome execute(
      EnrichmentRequest request,
      ModelResolution.Ready readyModel,
      boolean hasText,
      ActiveLookup initialLookup,
      Duration totalDeadline) {
    Map<String, Object> metadata = new LinkedHashMap<>();
    if (request.captureId() != null) {
      metadata.put("capture_id", request.captureId());
    }
    metadata.put("web_lookup_enabled", initialLookup != null);
    metadata.put("has_text", hasText);
    TraceRequest traceRequest =
        TraceRequest.builder()
            .spanName("dontskb.capture.enrich")
            .traceName("agent.capture.enrich")
            .observationType("agent")
            .sessionId(request.captureId())
            .userId(request.ownerId())
            .input(request.rawText() != null ? request.rawText() : request.sourceUrl())
            .metadata(metadata)
            .build();
    Span rootSpan = tracer.startSpan(traceRequest);
    try (Scope ignored = rootSpan.makeCurrent()) {
      RunOutcome outcome =
          executeWithFallback(request, readyModel, hasText, initialLookup, totalDeadline);
      if (outcome instanceof RunOutcome.Completed completed) {
        tracer.finishSpan(rootSpan, completed.rawOutput(), AgentTracer.LEVEL_DEFAULT, "completed");
      } else if (outcome instanceof RunOutcome.Failed failed) {
        tracer.finishSpan(
            rootSpan, failed.errorCode(), AgentTracer.LEVEL_ERROR, failed.errorCode());
      } else {
        tracer.finishSpan(
            rootSpan, "insufficient_material", AgentTracer.LEVEL_DEFAULT, "insufficient_material");
      }
      return outcome;
    } catch (RuntimeException | Error failure) {
      tracer.failSpan(rootSpan, failure);
      throw failure;
    } finally {
      rootSpan.end();
    }
  }

  private RunOutcome executeWithFallback(
      EnrichmentRequest request,
      ModelResolution.Ready readyModel,
      boolean hasText,
      ActiveLookup initialLookup,
      Duration totalDeadline) {
    // 1. 从模型目录选项推导推理强度、初始采样温度策略与最大输出 token，并冻结共享总截止时间。
    ModelExecutionOptions profileOptions = readyModel.profile().options();
    String reasoningEffort = resolveReasoningEffort(profileOptions);
    boolean useTemperature =
        reasoningEffort == null || EFFORT_NONE.equalsIgnoreCase(reasoningEffort);
    boolean useImages = readyModel.canUseImages();
    ActiveLookup useLookup = initialLookup;
    int maxOutputTokens = resolveMaxOutputTokens(profileOptions, reasoningEffort);
    long deadlineNanos = System.nanoTime() + totalDeadline.toNanos();

    // 2. 最多执行 4 次尝试：遇到温度/工具/图片参数不受支持时逐项降级重试，但始终受同一总截止时间约束。
    for (int attempt = 0; attempt < MAX_FALLBACK_ATTEMPTS; attempt++) {
      if (attempt > 0 && remainingMillis(deadlineNanos) < MIN_ATTEMPT_BUDGET_MILLIS) {
        return new RunOutcome.Failed(ERROR_MODEL_TIMEOUT);
      }
      if (!useImages && !hasText && useLookup == null) {
        return new RunOutcome.InsufficientMaterial();
      }
      AttemptPlan plan =
          new AttemptPlan(maxOutputTokens, reasoningEffort, useTemperature, useImages, useLookup);
      try {
        AtomicBoolean receivedWebContent = new AtomicBoolean();
        String rawOutput = invokeOnce(request, readyModel, plan, deadlineNanos, receivedWebContent);
        return new RunOutcome.Completed(
            rawOutput, useImages, receivedWebContent.get(), readyModel.config().modelName());
      } catch (RuntimeException failure) {
        // 停机或取消中断必须原样传播并恢复中断标志，绝不转为失败扣减重试次数。
        if (isInterrupted(failure)) {
          Thread.currentThread().interrupt();
          throw failure;
        }
        if (useTemperature && isTemperatureUnsupportedError(failure)) {
          useTemperature = false;
          continue;
        }
        if (useLookup != null && isToolUnsupportedError(failure)) {
          log.info("收集卡片默认模型不支持工具调用，已降级为直接理解，captureId={}", request.captureId());
          useLookup = null;
          continue;
        }
        if (useImages && isImageUnsupportedError(failure)) {
          if (!hasText && (useLookup == null || isBlank(request.sourceUrl()))) {
            log.warn("收集卡片仅有图片且默认模型不支持图片输入，captureId={}", request.captureId());
            return new RunOutcome.Failed(ERROR_VISION_UNSUPPORTED);
          }
          log.info("收集卡片默认模型不支持图片输入，已降级为纯文本理解，captureId={}", request.captureId());
          useImages = false;
          continue;
        }
        // 不可回退错误仅记录脱敏摘要并映射为固定受控错误码。
        logControlledFailure(request.captureId(), failure);
        return new RunOutcome.Failed(classifyFailure(failure));
      }
    }
    return new RunOutcome.Failed(ERROR_MODEL_REQUEST_FAILED);
  }

  /**
   * 检测当前线程或异常因果链是否携带中断信号。
   *
   * @param error 捕获到的异常
   * @return 若线程已中断或因果链含中断异常则返回 true
   */
  static boolean isInterrupted(Throwable error) {
    if (Thread.currentThread().isInterrupted()) {
      return true;
    }
    Set<Throwable> visited = Collections.newSetFromMap(new IdentityHashMap<>());
    Throwable current = error;
    while (current != null && visited.add(current)) {
      if (current instanceof InterruptedException
          || current instanceof ClosedByInterruptException) {
        return true;
      }
      current = current.getCause();
    }
    return false;
  }

  private Optional<ResolvedDefaultModel> resolveDefaultModel(String ownerId) {
    ModelCatalogHead head = modelProfiles.head(ownerId);
    if (head == null || isBlank(head.profileId())) {
      return Optional.empty();
    }
    Optional<ModelProfileView> profileOpt = modelProfiles.find(ownerId, head.profileId());
    if (profileOpt.isEmpty()) {
      return Optional.empty();
    }
    ModelProfileView profile = profileOpt.get();
    if (profile.archived() || !profile.enabled() || isBlank(profile.configurationVersionId())) {
      return Optional.empty();
    }
    Optional<ModelConfiguration> configOpt =
        modelProfiles.configuration(ownerId, profile.configurationVersionId());
    if (configOpt.isEmpty()) {
      return Optional.empty();
    }
    ModelConfiguration config = configOpt.get();
    if (!config.enabled()
        || isBlank(config.baseUrl())
        || isBlank(config.modelName())
        || isBlank(config.credential())) {
      return Optional.empty();
    }
    return Optional.of(new ResolvedDefaultModel(profile, config));
  }

  private String invokeOnce(
      EnrichmentRequest request,
      ModelResolution.Ready readyModel,
      AttemptPlan plan,
      long deadlineNanos,
      AtomicBoolean receivedWebContent) {
    // 1. 按单次 45s 上限与剩余总截止时间计算本轮请求超时和阻塞上限。
    long remainingMs = remainingMillis(deadlineNanos);
    if (remainingMs < MIN_ATTEMPT_BUDGET_MILLIS) {
      throw new IllegalStateException(
          "enrichment deadline exceeded", new TimeoutException("enrichment_deadline_exceeded"));
    }
    Duration attemptTimeout = Duration.ofMillis(Math.min(REQUEST_TIMEOUT.toMillis(), remainingMs));
    Model model = createModel(readyModel, plan, attemptTimeout);
    if (model instanceof GeminiChatModel) {
      model = ModelStreamSupport.wrapGeminiCompletion(model);
    }
    long blockMs =
        plan.webLookup() != null
            ? Math.max(1L, remainingMillis(deadlineNanos))
            : Math.max(
                1L,
                Math.min(
                    attemptTimeout.plusSeconds(BLOCK_GRACE_SECONDS).toMillis(),
                    remainingMillis(deadlineNanos)));

    // 2. 启用联网时交由有界 ReActAgent 自主按需调用 Tavily，否则直接发起单轮无工具流式调用。
    ModelCallTraceContext traceContext =
        ModelCallTraceContext.builder()
            .modelName(readyModel.config().modelName())
            .apiStyle(readyModel.config().apiStyle())
            .metadata(
                request.captureId() == null ? Map.of() : Map.of("capture_id", request.captureId()))
            .build();
    try {
      return plan.webLookup() != null
          ? invokeWithReAct(
              request, model, traceContext, plan, attemptTimeout, blockMs, receivedWebContent)
          : invokeWithoutTools(request, model, traceContext, blockMs, plan.includeImages());
    } catch (IllegalStateException blockingTimeout) {
      if (blockingTimeout.getMessage() != null
          && blockingTimeout.getMessage().contains(BLOCKING_READ_TIMEOUT_MARKER)) {
        throw new IllegalStateException(
            blockingTimeout.getMessage(), new TimeoutException("enrichment_block_timeout"));
      }
      throw blockingTimeout;
    }
  }

  private String invokeWithoutTools(
      EnrichmentRequest request,
      Model model,
      ModelCallTraceContext traceContext,
      long blockMs,
      boolean includeImages) {
    List<Msg> messages = buildMessages(request, includeImages);
    Flux<ChatResponse> stream =
        tracer.traceModelStream(
            traceContext, messages, List.of(), null, model.stream(messages, List.of(), null));
    List<ChatResponse> responses = stream.collectList().block(Duration.ofMillis(blockMs));
    return collectResponseText(responses);
  }

  private String invokeWithReAct(
      EnrichmentRequest request,
      Model model,
      ModelCallTraceContext traceContext,
      AttemptPlan plan,
      Duration attemptTimeout,
      long blockMs,
      AtomicBoolean receivedWebContent) {
    Toolkit toolkit = webLookup.buildToolkit(plan.webLookup());
    PermissionContextState permissionContext = webLookup.allowAllTools(toolkit);
    ExecutionConfig modelConfig =
        ExecutionConfig.builder().maxAttempts(1).timeout(attemptTimeout).build();
    ExecutionConfig toolConfig =
        ExecutionConfig.builder().maxAttempts(1).timeout(webLookup.toolExecutionTimeout()).build();
    Msg userMessage = buildUserMessage(request, plan.includeImages());
    RuntimeContext runtimeContext =
        RuntimeContext.builder().userId(request.ownerId()).sessionId(request.captureId()).build();
    // 多轮工具调用回放历史时剥离缺少加密元数据的推理块，避免上游 Responses 接口拒绝历史推理项。
    Model guardedModel =
        tracer.wrapModel(observeLookupInput(model, receivedWebContent), traceContext);
    ReActAgent.Builder agentBuilder =
        ReActAgent.builder()
            .name(AGENT_NAME)
            .sysPrompt(
                AgentPrompt.CAPTURE_ENRICHMENT.text()
                    + "\n\n"
                    + AgentPrompt.CAPTURE_ENRICHMENT_WEB.text())
            .model(guardedModel)
            .toolkit(toolkit)
            .permissionContext(permissionContext)
            .maxIters(MAX_TOOL_ITERS)
            .maxRetries(1)
            .enableMetaTool(false)
            .enableTaskList(false)
            .enablePendingToolRecovery(false)
            .modelExecutionConfig(modelConfig)
            .toolExecutionConfig(toolConfig);
    LangfuseAgentMiddleware tracing = tracer.middleware(AGENT_NAME);
    if (tracing != null) {
      agentBuilder.middleware(tracing);
    }
    try (ReActAgent agent = agentBuilder.build()) {
      io.opentelemetry.context.Context currentOtel = io.opentelemetry.context.Context.current();
      Msg reply =
          tracer
              .withOtelContext(agent.call(List.of(userMessage), runtimeContext), currentOtel)
              .block(Duration.ofMillis(blockMs));
      return reply == null || reply.getTextContent() == null ? "" : reply.getTextContent();
    }
  }

  private Model createModel(
      ModelResolution.Ready readyModel, AttemptPlan plan, Duration attemptTimeout) {
    ModelConfiguration config = readyModel.config();
    return AgentModelFactory.buildModel(
        config,
        readyModel.apiKey(),
        plan.maxOutputTokens(),
        plan.reasoningEffort(),
        plan.sendTemperature() ? LOW_TEMPERATURE : null,
        attemptTimeout,
        proxyResolver);
  }

  private List<Msg> buildMessages(EnrichmentRequest request, boolean includeImages) {
    Msg systemMessage =
        Msg.builder()
            .role(MsgRole.SYSTEM)
            .textContent(AgentPrompt.CAPTURE_ENRICHMENT.text())
            .build();
    Msg userMessage = buildUserMessage(request, includeImages);
    return List.of(systemMessage, userMessage);
  }

  private Msg buildUserMessage(EnrichmentRequest request, boolean includeImages) {
    List<ContentBlock> userBlocks = new ArrayList<>();
    String userPrompt = parser.buildUserPrompt(request, includeImages);
    TextBlock promptBlock = TextBlock.builder().text(userPrompt).build();
    userBlocks.add(promptBlock);
    if (includeImages) {
      for (ImageSample sample : request.images()) {
        if (sample == null) {
          continue;
        }
        String encoded = Base64.getEncoder().encodeToString(sample.bytes());
        Base64Source source = new Base64Source(sample.mediaType(), encoded);
        ImageBlock imageBlock = new ImageBlock(source);
        userBlocks.add(imageBlock);
      }
    }
    return Msg.builder().role(MsgRole.USER).content(userBlocks).build();
  }

  private static Model observeLookupInput(Model delegate, AtomicBoolean receivedWebContent) {
    boolean stripThinking = delegate instanceof OpenAIResponsesChatModel;
    return new Model() {
      @Override
      public Flux<ChatResponse> stream(
          List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
        List<Msg> input =
            stripThinking ? ModelStreamSupport.stripUnreplayableThinking(messages) : messages;
        receivedWebContent.set(CaptureWebLookup.containsSuppliedContent(input));
        return delegate.stream(input, tools, options);
      }

      @Override
      public String getModelName() {
        return delegate.getModelName();
      }

      @Override
      public boolean supportsNativeStructuredOutput() {
        return delegate.supportsNativeStructuredOutput();
      }

      @Override
      public boolean supportsNativeStructuredOutputWithTools() {
        return delegate.supportsNativeStructuredOutputWithTools();
      }

      @Override
      public boolean supportsToolChoiceSpecific() {
        return delegate.supportsToolChoiceSpecific();
      }

      @Override
      public int getContextWindowSize() {
        return delegate.getContextWindowSize();
      }
    };
  }

  private static String collectResponseText(List<ChatResponse> responses) {
    if (responses == null || responses.isEmpty()) {
      return "";
    }
    StringBuilder text = new StringBuilder();
    for (ChatResponse response : responses) {
      if (response == null || response.getContent() == null) {
        continue;
      }
      for (ContentBlock block : response.getContent()) {
        if (block instanceof TextBlock textBlock && textBlock.getText() != null) {
          text.append(textBlock.getText());
        }
      }
    }
    return text.toString();
  }

  private static long remainingMillis(long deadlineNanos) {
    long remainingNanos = deadlineNanos - System.nanoTime();
    return remainingNanos <= 0L ? 0L : Duration.ofNanos(remainingNanos).toMillis();
  }

  private static String resolveReasoningEffort(ModelExecutionOptions options) {
    if (options == null || isBlank(options.reasoningEffort())) {
      return null;
    }
    return options.reasoningEffort().strip();
  }

  private static int resolveMaxOutputTokens(ModelExecutionOptions options, String reasoningEffort) {
    if (options == null || options.maxOutputTokens() <= 0) {
      return DEFAULT_MAX_OUTPUT_TOKENS;
    }
    if (reasoningEffort != null && !EFFORT_NONE.equalsIgnoreCase(reasoningEffort)) {
      return options.maxOutputTokens();
    }
    return Math.min(options.maxOutputTokens(), DEFAULT_MAX_OUTPUT_TOKENS);
  }

  private static boolean isImageUnsupportedError(Throwable error) {
    Integer statusCode = extractStatusCode(error);
    if (statusCode != null && statusCode != 400 && statusCode != 415 && statusCode != 422) {
      return false;
    }
    String details = collectErrorDetails(error);
    for (String phrase : VISION_ERROR_PHRASES) {
      if (details.contains(phrase)) {
        return true;
      }
    }
    boolean mentionsVision =
        details.contains("image") || details.contains("vision") || details.contains("图片");
    if (!mentionsVision) {
      return false;
    }
    for (String verb : UNSUPPORTED_VERBS) {
      if (details.contains(verb)) {
        return true;
      }
    }
    return false;
  }

  private static boolean isTemperatureUnsupportedError(Throwable error) {
    Integer statusCode = extractStatusCode(error);
    if (statusCode != null && statusCode != 400 && statusCode != 422) {
      return false;
    }
    String details = collectErrorDetails(error);
    if (!details.contains("temperature")) {
      return false;
    }
    for (String verb : UNSUPPORTED_VERBS) {
      if (details.contains(verb)) {
        return true;
      }
    }
    return details.contains(UNSUPPORTED_ZH);
  }

  private static boolean isToolUnsupportedError(Throwable error) {
    Integer statusCode = extractStatusCode(error);
    if (statusCode != null && statusCode != 400 && statusCode != 422) {
      return false;
    }
    String details = collectErrorDetails(error);
    for (String phrase : TOOL_ERROR_PHRASES) {
      if (details.contains(phrase)) {
        return true;
      }
    }
    boolean mentionsTools =
        details.contains("tool") || details.contains("function") || details.contains("工具");
    if (!mentionsTools) {
      return false;
    }
    for (String verb : UNSUPPORTED_VERBS) {
      if (details.contains(verb)) {
        return true;
      }
    }
    return details.contains(UNSUPPORTED_ZH);
  }

  private static String classifyFailure(Throwable error) {
    if (hasTimeoutCause(error)) {
      return ERROR_MODEL_TIMEOUT;
    }
    Integer statusCode = extractStatusCode(error);
    if (statusCode != null) {
      if (statusCode == 401 || statusCode == 403) {
        return ERROR_MODEL_AUTH_FAILED;
      }
      if (statusCode == 429) {
        return ERROR_MODEL_RATE_LIMITED;
      }
    }
    return ERROR_MODEL_REQUEST_FAILED;
  }

  private static boolean hasTimeoutCause(Throwable error) {
    Set<Throwable> visited = Collections.newSetFromMap(new IdentityHashMap<>());
    Throwable current = error;
    while (current != null && visited.add(current)) {
      if (current instanceof TimeoutException
          || current instanceof SocketTimeoutException
          || current instanceof HttpTimeoutException) {
        return true;
      }
      current = current.getCause();
    }
    return false;
  }

  private static Integer extractStatusCode(Throwable error) {
    Set<Throwable> visited = Collections.newSetFromMap(new IdentityHashMap<>());
    Throwable current = error;
    while (current != null && visited.add(current)) {
      if (current instanceof ModelHttpException httpError && httpError.getStatusCode() != null) {
        return httpError.getStatusCode();
      }
      if (current instanceof OpenAIServiceException serviceError) {
        return serviceError.statusCode();
      }
      current = current.getCause();
    }
    return null;
  }

  private static String collectErrorDetails(Throwable error) {
    StringBuilder out = new StringBuilder();
    Set<Throwable> visited = Collections.newSetFromMap(new IdentityHashMap<>());
    Throwable current = error;
    while (current != null && visited.add(current)) {
      if (!isBlank(current.getMessage())) {
        out.append(current.getMessage().toLowerCase(Locale.ROOT)).append(' ');
      }
      if (current instanceof OpenAIServiceException serviceError) {
        serviceError
            .code()
            .ifPresent(code -> out.append(code.toLowerCase(Locale.ROOT)).append(' '));
        serviceError
            .param()
            .ifPresent(param -> out.append(param.toLowerCase(Locale.ROOT)).append(' '));
        serviceError
            .type()
            .ifPresent(type -> out.append(type.toLowerCase(Locale.ROOT)).append(' '));
        if (serviceError.body() != null) {
          out.append(serviceError.body().toString().toLowerCase(Locale.ROOT)).append(' ');
        }
      }
      current = current.getCause();
    }
    return out.toString();
  }

  private void logControlledFailure(String captureId, Throwable failure) {
    Integer statusCode = extractStatusCode(failure);
    Throwable root = rootCauseOf(failure);
    log.warn(
        "收集卡片 AI 理解调用失败，captureId={}，异常={}，根因={}，状态码={}",
        captureId,
        failure.getClass().getSimpleName(),
        root.getClass().getSimpleName(),
        statusCode);
  }

  private static Throwable rootCauseOf(Throwable error) {
    Set<Throwable> visited = Collections.newSetFromMap(new IdentityHashMap<>());
    Throwable current = error;
    while (current.getCause() != null && visited.add(current.getCause())) {
      current = current.getCause();
    }
    return current;
  }

  private static boolean isBlank(String value) {
    return value == null || value.isBlank();
  }

  /**
   * 账号当前已确认且可用的默认模型目录视图与不可变版本配置。
   *
   * @param profile 模型目录视图
   * @param config 不可变版本连接与凭据密文配置
   */
  private record ResolvedDefaultModel(ModelProfileView profile, ModelConfiguration config) {}

  /**
   * 单次模型调用尝试的可变降级参数组合。
   *
   * @param maxOutputTokens 单次请求最大输出 token 上限
   * @param reasoningEffort 可选推理强度，为 null 时不下发
   * @param sendTemperature 本次尝试是否下发低采样温度
   * @param includeImages 本次尝试是否发送多模态图片样本
   * @param webLookup 本次尝试是否挂载 Tavily 联网检索工具，为 null 时直接单轮调用
   */
  private record AttemptPlan(
      int maxOutputTokens,
      String reasoningEffort,
      boolean sendTemperature,
      boolean includeImages,
      ActiveLookup webLookup) {}

  /**
   * 账号默认模型与凭据解析结果。
   */
  sealed interface ModelResolution
      permits ModelResolution.Skipped, ModelResolution.Failed, ModelResolution.Ready {
    /**
     * 未配置默认模型、模型停用或纯图片卡片显式禁用视觉时的静默跳过结果。
     */
    record Skipped() implements ModelResolution {}

    /**
     * 凭据解密失败或为空时的受控失败结果。
     *
     * @param errorCode 固定受控错误码
     */
    record Failed(String errorCode) implements ModelResolution {}

    /**
     * 已就绪的模型配置与解密凭据快照；{@code toString} 显式脱敏 API Key 防止凭据泄漏。
     *
     * @param profile 模型目录视图
     * @param config 不可变版本模型配置
     * @param apiKey 已解密的临时模型调用密钥
     * @param canUseImages 初始尝试是否允许随请求发送图片样本
     */
    record Ready(
        ModelProfileView profile, ModelConfiguration config, String apiKey, boolean canUseImages)
        implements ModelResolution {
      @Override
      public String toString() {
        return "Ready[profileId="
            + profile.id()
            + ", modelName="
            + config.modelName()
            + ", canUseImages="
            + canUseImages
            + ", apiKey=[REDACTED]]";
      }
    }
  }

  /**
   * 单轮或含回退重试的模型执行结果。
   */
  sealed interface RunOutcome
      permits RunOutcome.Completed, RunOutcome.InsufficientMaterial, RunOutcome.Failed {
    /**
     * 模型调用成功返回的原始文本与实际生效的多模态标记。
     *
     * @param rawOutput 模型返回的原始文本输出
     * @param usedImages 最终成功尝试是否实际发送了图片样本
     * @param receivedWebContent 最终模型请求是否实际收到工具返回的来源正文或搜索节选
     * @param modelName 实际调用的模型名称
     */
    record Completed(
        String rawOutput, boolean usedImages, boolean receivedWebContent, String modelName)
        implements RunOutcome {}

    /** 降级后没有可用的文字、图片或检索材料。 */
    record InsufficientMaterial() implements RunOutcome {}

    /**
     * 模型调用在所有允许回退尝试后仍失败时的受控错误码。
     *
     * @param errorCode 固定受控错误码
     */
    record Failed(String errorCode) implements RunOutcome {}
  }
}
