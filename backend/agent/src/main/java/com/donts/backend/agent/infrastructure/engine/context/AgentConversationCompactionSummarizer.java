package com.donts.backend.agent.infrastructure.engine.context;

import com.donts.backend.agent.application.conversation.dto.CompactionSummaryRequest;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionSummarizer;
import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.ContextOverflowDetector;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.ModelCallTraceContext;
import com.donts.backend.agent.infrastructure.engine.observability.TraceRequest;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.Model;
import io.agentscope.extensions.model.gemini.GeminiChatModel;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeoutException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 会话级手动压缩的模型调用适配器：在 {@code agentBlockingScheduler} 与共享 {@link AgentModelGate} 下执行
 * 单次无工具摘要生成，严格限制 72 秒模型调用超时、15 秒门禁等待与 8,000 字符输出上限，绝不占用数据库事务。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class AgentConversationCompactionSummarizer implements ConversationCompactionSummarizer {
  /** 单次会话压缩模型请求总超时（秒），与门禁等待之和保持在 HTTP 异步超时与网关超时之内。 */
  public static final int MAX_TIMEOUT_SECONDS = 72;

  /** 模型并发门禁排队等待超时（秒）。 */
  public static final Duration GATE_WAIT_TIMEOUT = Duration.ofSeconds(15);

  /** 单次会话压缩请求最大输出 token 上限，为推理模型的思考与最终摘要预留充足余量。 */
  public static final int MAX_OUTPUT_TOKENS = 16_384;

  /** OpenAI Responses 模型在摘要任务中使用的降级推理强度。 */
  private static final String COMPACTION_EFFORT_LOW = "low";

  /** 摘要失败日志中允许保留的脱敏诊断详情最大字符数。 */
  private static final int MAX_LOG_DETAIL_CHARS = 200;

  /** 终止标记写入诊断信息时的最大字符数。 */
  private static final int MAX_FINISH_REASON_CHARS = 64;

  /** 会话压缩交接摘要最大允许字符数。 */
  public static final int MAX_SUMMARY_CHARS = 8_000;

  /** 按已确认版本与个人凭据构建模型的受控工厂。 */
  private final AgentModelFactory models;

  /** 进程内所有交互式模型请求共享的并发准入门禁。 */
  private final AgentModelGate modelGate;

  /** 隔离阻塞模型流的有界阻塞调度器。 */
  private final Scheduler agentBlockingScheduler;

  /** Langfuse OTel 追踪门面。 */
  private final AgentTracer tracer;

  @Override
  public CompletableFuture<String> summarize(CompactionSummaryRequest request) {
    ModelExecutionOptions configured =
        request.options() == null ? ModelExecutionOptions.defaults() : request.options();
    int timeoutSeconds = Math.min(MAX_TIMEOUT_SECONDS, configured.requestTimeoutSeconds());
    int maxOutputTokens = Math.min(MAX_OUTPUT_TOKENS, configured.maxOutputTokens());
    String reasoningEffort = compactionReasoningEffort(configured.reasoningEffort());
    ModelExecutionOptions bounded =
        new ModelExecutionOptions(
            reasoningEffort,
            maxOutputTokens,
            timeoutSeconds,
            configured.outputCapSource(),
            configured.contextWindowTokens());
    List<Msg> messages = buildMessages(request);
    Mono<AgentModelGate.Permit> permitAcquisition =
        modelGate
            .acquire()
            .timeout(GATE_WAIT_TIMEOUT)
            .onErrorMap(
                error ->
                    error instanceof TimeoutException || error instanceof RejectedExecutionException
                        ? new BusinessException(ErrorCode.RATE_LIMITED)
                        : error);
    TraceRequest traceRequest =
        TraceRequest.builder()
            .spanName("dontskb.conversation.compaction")
            .traceName("agent.conversation.compaction")
            .observationType("span")
            .sessionId(request.conversationId())
            .userId(request.ownerId())
            .input(request.sourceTranscript())
            .metadata(
                request.instruction() == null
                    ? Map.of()
                    : Map.of("instruction", request.instruction()))
            .build();
    return tracer
        .traceMono(
            traceRequest,
            ignoredSpan ->
                Mono.usingWhen(
                    permitAcquisition,
                    permit ->
                        invokeModel(
                            request.ownerId(),
                            request.modelVersion(),
                            bounded,
                            messages,
                            timeoutSeconds),
                    permit -> Mono.fromRunnable(permit::close),
                    (permit, error) -> Mono.fromRunnable(permit::close),
                    permit -> Mono.fromRunnable(permit::close)))
        .subscribeOn(agentBlockingScheduler)
        .toFuture();
  }

  private Mono<String> invokeModel(
      String ownerId,
      String modelVersion,
      ModelExecutionOptions options,
      List<Msg> messages,
      int timeoutSeconds) {
    return Mono.defer(
            () -> {
              Model model;
              try {
                model = models.create(ownerId, modelVersion, options);
              } catch (BusinessException unavailable) {
                return Mono.error(unavailable);
              } catch (RuntimeException unavailable) {
                return Mono.error(new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE));
              }
              boolean strictTerminal =
                  model instanceof GeminiChatModel || model instanceof OpenAIResponsesChatModel;
              String apiStyle =
                  model instanceof GeminiChatModel
                      ? "gemini"
                      : model instanceof OpenAIResponsesChatModel ? "responses" : null;
              ModelCallTraceContext traceContext =
                  ModelCallTraceContext.builder()
                      .modelName(model.getModelName())
                      .apiStyle(apiStyle)
                      .metadata(Map.of("compaction", true))
                      .build();
              Flux<ChatResponse> stream =
                  tracer.traceModelStream(
                      traceContext,
                      messages,
                      List.of(),
                      null,
                      model.stream(messages, List.of(), null));
              return stream
                  .reduce(new SummaryAccumulator(strictTerminal), SummaryAccumulator::accept)
                  .map(SummaryAccumulator::finish)
                  .timeout(Duration.ofSeconds(timeoutSeconds))
                  .onErrorMap(this::classifyFailure);
            })
        .subscribeOn(agentBlockingScheduler);
  }

  private Throwable classifyFailure(Throwable error) {
    if (error instanceof BusinessException) {
      return error;
    }
    if (ContextOverflowDetector.isContextOverflow(error)) {
      log.warn("会话压缩摘要模型上下文超窗：cause={}", error.getClass().getSimpleName());
      return new BusinessException(ErrorCode.AGENT_SCOPE_REQUIRED);
    }
    if (error instanceof RejectedExecutionException) {
      return new BusinessException(ErrorCode.RATE_LIMITED);
    }
    String safeDetail =
        error.getMessage() == null
            ? ""
            : TraceText.limit(TraceText.scrub(error.getMessage()), MAX_LOG_DETAIL_CHARS);
    log.warn("会话压缩摘要模型调用失败：cause={}, detail={}", error.getClass().getSimpleName(), safeDetail);
    return new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
  }

  /**
   * 为会话摘要适当下调高/中推理强度以加快收敛并降低截断风险；保留 null（Gemini 必需）、none 与 low。
   *
   * @param configured 模型配置中的原始推理强度
   * @return 适用于单次摘要生成的推理强度
   */
  private static String compactionReasoningEffort(String configured) {
    if (configured == null) {
      return null;
    }
    String normalized = configured.strip();
    if ("high".equalsIgnoreCase(normalized) || "medium".equalsIgnoreCase(normalized)) {
      return COMPACTION_EFFORT_LOW;
    }
    return configured;
  }

  private static List<Msg> buildMessages(CompactionSummaryRequest request) {
    Msg system =
        Msg.builder()
            .role(MsgRole.SYSTEM)
            .textContent(AgentPrompt.CONVERSATION_COMPACTION.text())
            .build();
    StringBuilder userText = new StringBuilder();
    if (request.instruction() != null && !request.instruction().isBlank()) {
      userText.append("【用户指定的保留重点】\n").append(request.instruction().strip()).append("\n\n");
    }
    userText.append("【待压缩的较早对话历史】\n").append(request.sourceTranscript());
    Msg user = Msg.builder().role(MsgRole.USER).textContent(userText.toString()).build();
    return List.of(system, user);
  }

  /** 单次无工具流式摘要响应累加器。 */
  private static final class SummaryAccumulator {
    /** 官方流式提供方是否要求完整终止标记。 */
    private final boolean strictTerminal;

    /** 累积的脱敏前正文缓冲。 */
    private final StringBuilder text = new StringBuilder();

    /** 是否已观测到完整终止标记。 */
    private boolean completed;

    private SummaryAccumulator(boolean strictTerminal) {
      this.strictTerminal = strictTerminal;
    }

    private SummaryAccumulator accept(ChatResponse chunk) {
      if (chunk == null) {
        return this;
      }
      String finish = chunk.getFinishReason();
      if (finish != null) {
        if (strictTerminal
            && !"completed".equalsIgnoreCase(finish)
            && !"stop".equalsIgnoreCase(finish)) {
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
          throw new IllegalStateException("Unexpected tool call in compaction summary");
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
        throw new IllegalStateException("Empty compaction summary reply");
      }
      return safe;
    }
  }
}
