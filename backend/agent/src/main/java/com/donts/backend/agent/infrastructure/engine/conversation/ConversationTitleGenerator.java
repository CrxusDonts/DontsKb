package com.donts.backend.agent.infrastructure.engine.conversation;

import com.donts.backend.agent.application.conversation.port.ConversationAutoTitleStore;
import com.donts.backend.agent.application.conversation.port.ConversationTitleGenerationTrigger;
import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy;
import com.donts.backend.agent.application.model.dto.ConversationModelSelection;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.model.port.TaskModelSelectionStore;
import com.donts.backend.agent.domain.conversation.service.ConversationTitleFormatter;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.ModelCallTraceContext;
import com.donts.backend.agent.infrastructure.engine.observability.TraceRequest;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.Model;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.context.Scope;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.concurrent.Semaphore;
import java.util.concurrent.ThreadFactory;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;

/**
 * 会话首轮完成后的异步低思考标题生成器：在虚拟线程中无事务调用当前会话生效模型（无工具、最低思考档位、
 * 最大输出 1024 token、总时限 20 秒），清洗后原子写回会话标题并广播 {@code title_changed} SSE 事件。
 */
@Slf4j
@Component
public class ConversationTitleGenerator implements ConversationTitleGenerationTrigger {
  /** 送往标题模型的首轮用户请求最大字符节选预算。 */
  private static final int MAX_USER_EXCERPT_CHARS = 600;

  /** 送往标题模型的助手答复最大字符节选预算。 */
  private static final int MAX_ANSWER_EXCERPT_CHARS = 400;

  /** 标题生成单次请求最大输出 token 上限（为思考模型预留思维链预算，避免仅消耗思考 token 而无正文）。 */
  private static final int MAX_OUTPUT_TOKENS = 1024;

  /** 失败告警日志中异常摘要的最大字符数。 */
  private static final int MAX_LOG_DETAIL_CHARS = 160;

  /** {@link ModelExecutionOptions} 允许的最小请求超时秒数。 */
  private static final int MIN_OPTION_TIMEOUT_SECONDS = 30;

  /** 单次响应累积原始字符保护上限。 */
  private static final int MAX_RAW_REPLY_CHARS = 256;

  /** 本进程后台自动命名允许的最大并发虚拟线程数。 */
  private static final int MAX_CONCURRENT_JOBS = 4;

  /** 包括门禁等待与模型流式读取的完整时限。 */
  private static final Duration DEADLINE = Duration.ofSeconds(20);

  /** 会话自动命名资格核验与原子写回端口。 */
  private final ConversationAutoTitleStore titleStore;

  /** 读取当前会话生效模型选择的持久化端口。 */
  private final TaskModelSelectionStore selections;

  /** 校验模型可用性与读取生效思考档位目录。 */
  private final ModelProfiles profiles;

  /** 按已确认版本构造无状态模型实例的工厂。 */
  private final AgentModelFactory factory;

  /** 进程内所有模型请求共享的并发准入门禁。 */
  private final AgentModelGate gate;

  /** Langfuse OTel 追踪门面。 */
  private final AgentTracer tracer;

  /** 异步派发后台命名任务的执行器。 */
  private final Executor executor;

  /** 同一会话在途去重集合，防止并发触发重复命名调用。 */
  private final Set<String> inFlight = ConcurrentHashMap.newKeySet();

  /** 后台命名并发上限信号量，突发完成时静默限流而不堆积线程。 */
  private final Semaphore concurrencyLimit = new Semaphore(MAX_CONCURRENT_JOBS);

  /**
   * Spring 装配构造器，默认在命名虚拟线程上异步执行标题生成。
   *
   * @param titleStore 会话自动命名资格核验与原子写回端口
   * @param selections 会话模型选择存储端口
   * @param profiles 账号模型目录与选项解析入口
   * @param factory 模型客户端工厂
   * @param gate 共享模型并发门禁
   * @param tracer 追踪门面
   */
  @Autowired
  public ConversationTitleGenerator(
      ConversationAutoTitleStore titleStore,
      TaskModelSelectionStore selections,
      ModelProfiles profiles,
      AgentModelFactory factory,
      AgentModelGate gate,
      AgentTracer tracer) {
    this(titleStore, selections, profiles, factory, gate, tracer, virtualThreadExecutor());
  }

  ConversationTitleGenerator(
      ConversationAutoTitleStore titleStore,
      TaskModelSelectionStore selections,
      ModelProfiles profiles,
      AgentModelFactory factory,
      AgentModelGate gate,
      AgentTracer tracer,
      Executor executor) {
    this.titleStore = titleStore;
    this.selections = selections;
    this.profiles = profiles;
    this.factory = factory;
    this.gate = gate;
    this.tracer = tracer == null ? AgentTracer.noop() : tracer;
    this.executor = executor == null ? virtualThreadExecutor() : executor;
  }

  @Override
  public void scheduleIfEligible(
      String ownerId,
      String conversationId,
      String taskId,
      String userPrompt,
      String assistantAnswer) {
    if (StringUtils.isBlank(ownerId)
        || StringUtils.isBlank(conversationId)
        || StringUtils.isBlank(userPrompt)) {
      return;
    }
    if (!inFlight.add(conversationId)) {
      return;
    }
    if (!concurrencyLimit.tryAcquire()) {
      inFlight.remove(conversationId);
      return;
    }
    try {
      executor.execute(
          () -> runSafely(ownerId, conversationId, taskId, userPrompt, assistantAnswer));
    } catch (RuntimeException rejected) {
      concurrencyLimit.release();
      inFlight.remove(conversationId);
      log.debug(
          "会话自动标题任务派发被跳过：conversationId={}, cause={}",
          conversationId,
          rejected.getClass().getSimpleName());
    }
  }

  private void runSafely(
      String ownerId,
      String conversationId,
      String taskId,
      String userPrompt,
      String assistantAnswer) {
    try {
      generateAndApply(ownerId, conversationId, taskId, userPrompt, assistantAnswer);
    } catch (Exception error) {
      String safeDetail =
          error.getMessage() == null
              ? ""
              : TraceText.limit(TraceText.scrub(error.getMessage()), MAX_LOG_DETAIL_CHARS);
      log.warn(
          "会话自动标题生成失败已跳过：conversationId={}, cause={}, detail={}",
          conversationId,
          error.getClass().getSimpleName(),
          safeDetail);
    } finally {
      concurrencyLimit.release();
      inFlight.remove(conversationId);
    }
  }

  private void generateAndApply(
      String ownerId,
      String conversationId,
      String taskId,
      String userPrompt,
      String assistantAnswer) {
    if (!titleStore.isEligibleForAutoTitle(ownerId, conversationId)) {
      return;
    }
    Optional<ConversationModelSelection> current = selections.current(ownerId, conversationId);
    if (current.isEmpty() || current.get().selection() == null) {
      return;
    }
    ModelSelection selection = current.get().selection();
    ModelView bound = profiles.resolveForDispatch(ownerId, selection);
    ModelExecutionOptions configured = profiles.optionsForDispatch(ownerId, selection);
    ModelProfileView profile = profiles.findProfile(ownerId, selection).orElse(null);
    String effort = selectLowThinkingEffort(bound, profile);
    int maxTokens = Math.min(MAX_OUTPUT_TOKENS, configured.maxOutputTokens());
    ModelExecutionOptions limited =
        new ModelExecutionOptions(effort, maxTokens, MIN_OPTION_TIMEOUT_SECONDS);
    String userContent = buildUserPrompt(userPrompt, assistantAnswer);
    Msg systemMsg =
        Msg.builder()
            .role(MsgRole.SYSTEM)
            .textContent(AgentPrompt.CONVERSATION_TITLE.text())
            .build();
    Msg userMsg = Msg.builder().role(MsgRole.USER).textContent(userContent).build();
    List<Msg> messages = List.of(systemMsg, userMsg);

    String rawTitle =
        invokeTitleModel(ownerId, conversationId, taskId, bound, limited, messages, userContent);
    String sanitized = ConversationTitleFormatter.sanitizeGenerated(rawTitle);
    if (sanitized != null) {
      titleStore.applyAutoTitle(ownerId, conversationId, taskId, sanitized);
    } else {
      int rawLength = rawTitle == null ? 0 : rawTitle.length();
      String modelName =
          StringUtils.defaultIfBlank(profile == null ? null : profile.modelName(), bound.name());
      log.warn(
          "会话自动标题生成未返回可用标题：conversationId={}, modelName={}, rawLength={}",
          conversationId,
          modelName,
          rawLength);
    }
  }

  private String invokeTitleModel(
      String ownerId,
      String conversationId,
      String taskId,
      ModelView bound,
      ModelExecutionOptions limited,
      List<Msg> messages,
      String userContent) {
    long deadlineNanos = System.nanoTime() + DEADLINE.toNanos();
    Map<String, Object> metadata =
        StringUtils.isBlank(taskId) ? Map.of() : Map.of("task_id", taskId);
    TraceRequest traceRequest =
        TraceRequest.builder()
            .spanName("dontskb.conversation.auto_title")
            .traceName("agent.conversation.auto_title")
            .observationType("span")
            .sessionId(conversationId)
            .userId(ownerId)
            .input(userContent)
            .metadata(metadata)
            .build();
    Span rootSpan = tracer.startSpan(traceRequest);
    try (Scope ignored = rootSpan.makeCurrent();
        AgentModelGate.Permit permit = gate.acquire().block(DEADLINE)) {
      if (permit == null) {
        return null;
      }
      long remainingNanos = deadlineNanos - System.nanoTime();
      if (remainingNanos <= 0L) {
        return null;
      }
      Model model = factory.create(ownerId, bound.version(), limited);
      String modelName = StringUtils.defaultIfBlank(model.getModelName(), bound.name());
      ModelCallTraceContext traceContext =
          ModelCallTraceContext.builder()
              .modelName(modelName)
              .apiStyle(bound.apiStyle())
              .metadata(metadata)
              .build();
      Flux<ChatResponse> stream =
          tracer.traceModelStream(
              traceContext, messages, List.of(), null, model.stream(messages, List.of(), null));
      String raw =
          stream
              .reduce(new TitleReplyAccumulator(), TitleReplyAccumulator::accept)
              .map(TitleReplyAccumulator::text)
              .block(Duration.ofNanos(remainingNanos));
      tracer.finishSpan(rootSpan, raw, AgentTracer.LEVEL_DEFAULT, null);
      return raw;
    } catch (RuntimeException failed) {
      tracer.failSpan(rootSpan, failed);
      throw failed;
    } finally {
      rootSpan.end();
    }
  }

  private static String selectLowThinkingEffort(ModelView bound, ModelProfileView profile) {
    if (bound == null || profile == null || profile.effectiveSupportedEfforts().isEmpty()) {
      return null;
    }
    String lowest = profile.effectiveSupportedEfforts().getFirst();
    boolean lowTier =
        ModelReasoningEffortPolicy.EFFORT_NONE.equals(lowest)
            || ModelReasoningEffortPolicy.EFFORT_MINIMAL.equals(lowest)
            || ModelReasoningEffortPolicy.EFFORT_LOW.equals(lowest);
    if (lowTier
        && ModelReasoningEffortPolicy.isAllowedEffort(
            bound.apiStyle(), profile.modelName(), lowest)) {
      return lowest;
    }
    return null;
  }

  private static String buildUserPrompt(String userPrompt, String assistantAnswer) {
    String cleanedPrompt = ConversationTitleFormatter.stripVisualCommandPrefix(userPrompt);
    StringBuilder builder = new StringBuilder();
    builder.append("【用户请求】\n").append(boundedExcerpt(cleanedPrompt, MAX_USER_EXCERPT_CHARS));
    String answerExcerpt = boundedExcerpt(assistantAnswer, MAX_ANSWER_EXCERPT_CHARS);
    if (!answerExcerpt.isEmpty()) {
      builder.append("\n\n【助手答复节选】\n").append(answerExcerpt);
    }
    return builder.toString();
  }

  private static String boundedExcerpt(String text, int maxChars) {
    if (StringUtils.isBlank(text)) {
      return "";
    }
    String stripped = text.strip();
    if (stripped.length() <= maxChars) {
      return stripped;
    }
    int cut = maxChars;
    if (cut > 0 && Character.isHighSurrogate(stripped.charAt(cut - 1))) {
      cut--;
    }
    return stripped.substring(0, cut).stripTrailing();
  }

  private static Executor virtualThreadExecutor() {
    ThreadFactory factory = Thread.ofVirtual().name("agent-title-", 0).factory();
    return runnable -> factory.newThread(runnable).start();
  }

  /** 收集无工具纯文本标题流式响应的轻量累加器。 */
  private static final class TitleReplyAccumulator {
    /** 已累积的原始响应字符缓冲。 */
    private final StringBuilder buffer = new StringBuilder();

    private TitleReplyAccumulator accept(ChatResponse chunk) {
      if (chunk == null || chunk.getContent() == null) {
        return this;
      }
      for (ContentBlock block : chunk.getContent()) {
        if (block instanceof ToolUseBlock) {
          throw new IllegalStateException("Unexpected tool call in conversation title generation");
        }
        if (block instanceof TextBlock textBlock && textBlock.getText() != null) {
          appendBounded(textBlock.getText());
        }
      }
      return this;
    }

    private void appendBounded(String delta) {
      int remaining = MAX_RAW_REPLY_CHARS - buffer.length();
      if (remaining <= 0) {
        return;
      }
      if (delta.length() <= remaining) {
        buffer.append(delta);
        return;
      }
      int cut = remaining;
      if (cut > 0 && Character.isHighSurrogate(delta.charAt(cut - 1))) {
        cut--;
      }
      buffer.append(delta, 0, cut);
    }

    private String text() {
      return buffer.toString();
    }
  }
}
