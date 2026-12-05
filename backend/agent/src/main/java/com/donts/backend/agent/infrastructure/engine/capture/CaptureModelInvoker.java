package com.donts.backend.agent.infrastructure.engine.capture;

import com.donts.backend.agent.application.capture.CaptureEnrichmentParser;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureModelRunner.AttemptPlan;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureModelRunner.ModelResolution;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.ModelStreamSupport;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.LangfuseAgentMiddleware;
import com.donts.backend.agent.infrastructure.engine.observability.ModelCallTraceContext;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentRequest;
import com.donts.backend.capture.api.CaptureAiEnricher.ImageSample;
import com.donts.backend.common.net.OutboundProxyResolver;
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
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.permission.PermissionContextState;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.extensions.model.gemini.GeminiChatModel;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import io.opentelemetry.context.Context;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import lombok.RequiredArgsConstructor;
import org.springframework.util.CollectionUtils;
import reactor.core.publisher.Flux;

/**
 * 收集卡片后台理解的单次模型调用执行器。
 *
 * <p>负责按当前尝试方案组装系统/用户多模态消息、创建无状态模型实例，并在剩余时间预算内以单轮直连或有界 ReActAgent 联网检索模式完成一次调用。
 */
@RequiredArgsConstructor
final class CaptureModelInvoker {
  /**
   * 剩余时间低于该阈值时不再发起新的模型尝试，避免无意义阻塞。
   */
  static final long MIN_ATTEMPT_BUDGET_MILLIS = 100L;

  /**
   * 单次理解模型请求的超时预算，避免长时间挂起后台理解队列。
   */
  private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(45);

  /**
   * 阻塞等待无工具模型响应时的额外宽限秒数，给底层 HTTP 超时先落盘的机会。
   */
  private static final long BLOCK_GRACE_SECONDS = 5L;

  /**
   * 默认使用的低采样温度，保证摘要与标签输出稳定。
   */
  private static final double LOW_TEMPERATURE = 0.2;

  /**
   * 启用 Tavily 工具时允许的最大 ReAct 推理轮次，防止模型循环调用工具。
   */
  private static final int MAX_TOOL_ITERS = 4;

  /**
   * ReActAgent 运行标识名称。
   */
  private static final String AGENT_NAME = "capture-enricher";

  /**
   * Reactor 阻塞读超时异常消息片段。
   */
  private static final String BLOCKING_READ_TIMEOUT_MARKER = "Timeout on blocking read";

  /**
   * 卡片提示词组装器，供单轮和多轮调用生成用户消息。
   */
  private final CaptureEnrichmentParser parser;

  /**
   * 可选联网检索适配器，用于按需构造只读 Tavily 工具集与权限上下文。
   */
  private final CaptureWebLookup webLookup;

  /**
   * 按账号解析模型出站代理。
   */
  private final OutboundProxyResolver proxyResolver;

  /**
   * Langfuse OTel 追踪门面。
   */
  private final AgentTracer tracer;

  /**
   * 在共享截止时间内执行一次模型调用尝试。
   *
   * @param request 收集卡片理解请求
   * @param readyModel 已解析的模型配置与凭据
   * @param plan 当前尝试的降级参数方案
   * @param deadlineNanos 共享总截止时间的单调纳秒戳
   * @param receivedWebContent 记录模型请求是否实际收到联网工具返回的正文内容
   * @return 原始模型文本输出
   */
  String invokeOnce(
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

  /**
   * 计算距离单调截止时间戳的剩余毫秒数。
   *
   * @param deadlineNanos 单调截止纳秒戳
   * @return 非负剩余毫秒数
   */
  static long remainingMillis(long deadlineNanos) {
    long remainingNanos = deadlineNanos - System.nanoTime();
    return remainingNanos <= 0L ? 0L : Duration.ofNanos(remainingNanos).toMillis();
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
      Context currentOtel = Context.current();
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
    if (CollectionUtils.isEmpty(responses)) {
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
}
