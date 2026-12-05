package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.Reason;
import com.donts.backend.common.error.BusinessException;
import com.google.genai.errors.ApiException;
import com.google.genai.errors.GenAiIOException;
import com.openai.errors.OpenAIIoException;
import com.openai.errors.OpenAIServiceException;
import io.agentscope.core.agent.accumulator.ToolCallsAccumulator;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.ModelHttpException;
import java.io.IOException;
import java.net.SocketTimeoutException;
import java.net.http.HttpTimeoutException;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.exception.ExceptionUtils;
import org.springframework.util.CollectionUtils;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/**
 * 任务模型流式终态守卫、传输异常分类与零输出瞬态故障判定器。
 *
 * <p>集中处理 Gemini/Responses 显式终态校验、被 MAX_TOKENS 截断工具识别、传输/超时异常归类及脱敏诊断提取。
 */
final class TaskModelStreamGuard {
  /**
   * 沙箱文件工具使用的相对路径参数。
   */
  private static final String PATH = "path";

  /**
   * 允许在零输出前自动重试的瞬态 HTTP 状态码集合。
   */
  private static final Set<Integer> RETRYABLE_HTTP_STATUSES = Set.of(429, 502, 503, 524);

  private TaskModelStreamGuard() {}

  /**
   * 强制要求提供商流返回显式终态标记，拒绝静默 EOF 触发工具调用。
   *
   * @param provider 底层模型响应流
   * @param gemini 是否为 Gemini 协议流
   * @return 附带终态守卫的响应流
   */
  static Flux<ChatResponse> requireProviderTerminal(Flux<ChatResponse> provider, boolean gemini) {
    AtomicBoolean toolOutput = new AtomicBoolean();
    AtomicBoolean completed = new AtomicBoolean();
    ToolCallsAccumulator calls = new ToolCallsAccumulator();
    return provider
        .map(
            part -> {
              boolean hasContent = !CollectionUtils.isEmpty(part.getContent());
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

  /**
   * 判断零输出阶段捕获的原始异常是否属于可自动退避重试的瞬态网络或限流故障。
   *
   * @param error 捕获到的异常
   * @return 可安全重试返回 true
   */
  static boolean isTransientZeroOutputError(Throwable error) {
    if (error == null) {
      return false;
    }
    boolean transientMatch = false;
    for (Throwable cause : ExceptionUtils.getThrowableList(error)) {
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
    }
    return transientMatch;
  }

  /**
   * 将底层超时或传输中断异常归类为受控 {@link IncompleteModelOutputException}，保留取消与中断语义。
   *
   * @param error 底层流抛出的异常
   * @return 归类后的异常或原始异常
   */
  static Throwable classifyTransportError(Throwable error) {
    Reason reason = null;
    for (Throwable cause : ExceptionUtils.getThrowableList(error)) {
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

  /**
   * 从异常链提取供脱敏告警日志使用的固定数字状态码与输出中断原因。
   *
   * @param failure 捕获到的流异常
   * @return 脱敏诊断摘要
   */
  static FailureDiagnostics inspectFailure(Throwable failure) {
    Integer httpStatus = null;
    Reason termination = null;
    List<Throwable> chain = ExceptionUtils.getThrowableList(failure);
    int limit = Math.min(chain.size(), 8);
    for (int i = 0; i < limit; i++) {
      Throwable cause = chain.get(i);
      if (cause instanceof IncompleteModelOutputException incomplete) {
        termination = incomplete.getReason();
      } else if (httpStatus == null) {
        httpStatus = providerStatus(cause);
      }
    }
    return new FailureDiagnostics(httpStatus, termination);
  }

  /**
   * 从单层提供商异常中提取 HTTP 状态码。
   *
   * @param error 单层异常对象
   * @return HTTP 状态码，非提供商 HTTP 异常返回 null
   */
  static Integer providerStatus(Throwable error) {
    return switch (error) {
      case ApiException google -> google.code();
      case OpenAIServiceException openai -> openai.statusCode();
      case ModelHttpException model -> model.getStatusCode();
      default -> null;
    };
  }

  private static void identifyInterruptedTool(
      IncompleteModelOutputException failure, List<ToolUseBlock> calls) {
    if (calls.size() != 1) {
      return;
    }
    ToolUseBlock call = calls.getFirst();
    if (StringUtils.isBlank(call.getName())) {
      return;
    }
    Map<String, Object> input = call.getInput();
    String path =
        !call.hasMalformedArguments() && input != null && input.get(PATH) instanceof String text
            ? text
            : null;
    failure.identifyInterruptedTool(call.getName(), path);
  }

  /**
   * 从模型流异常链提取的脱敏结构化诊断字段。
   *
   * @param httpStatus 提供商返回的 HTTP 状态码，缺失时为空
   * @param termination 受控模型输出中断原因，非输出中断时为空
   */
  record FailureDiagnostics(Integer httpStatus, Reason termination) {}
}
