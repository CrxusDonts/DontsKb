package com.donts.backend.agent.infrastructure.engine.observability;

import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.common.error.BusinessException;
import com.google.genai.errors.ApiException;
import com.openai.errors.OpenAIServiceException;
import io.agentscope.core.model.ModelHttpException;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.StatusCode;
import java.util.List;
import java.util.regex.Pattern;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.exception.ExceptionUtils;

/**
 * 在 Span 上记录凭据安全的失败现场：保留异常类名、状态码与可读诊断信息，仅过滤 API Key、Bearer 等运行凭据。
 */
public final class SafeErrorRecorder {
  /** Langfuse 观察级别属性键。 */
  private static final String ATTR_LEVEL = "langfuse.observation.level";

  /** Langfuse 状态消息属性键。 */
  private static final String ATTR_STATUS_MESSAGE = "langfuse.observation.status_message";

  /** OpenTelemetry 标准异常类型属性键。 */
  private static final String ATTR_ERROR_TYPE = "error.type";

  /** 业务错误码元数据键。 */
  private static final String ATTR_META_ERROR_CODE = "langfuse.observation.metadata.error_code";

  /** HTTP 状态码元数据键。 */
  private static final String ATTR_META_HTTP_STATUS = "langfuse.observation.metadata.http_status";

  /** 模型中断原因元数据键。 */
  private static final String ATTR_META_TERMINATION =
      "langfuse.observation.metadata.termination_reason";

  /** 错误级别值。 */
  private static final String LEVEL_ERROR = "ERROR";

  /** 脱敏替换标记。 */
  private static final String REDACTED = "[redacted]";

  /** 匹配 Google Gemini API Key、Langfuse 公私钥与其他常见密钥前缀。 */
  private static final Pattern EXTRA_KEYS =
      Pattern.compile("(?:AIza[0-9A-Za-z_-]{16,}|(?:pk|sk)-lf-[0-9A-Za-z_-]{8,})");

  /** 匹配上游请求头中显式回显的鉴权头（含 Bearer/Basic）或 API Key。 */
  private static final Pattern HEADER_CREDENTIALS =
      Pattern.compile(
          "(?i)((?:authorization|proxy-authorization|x-proxy-authorization|x-goog-api-key|x-api-key)\\s*[:=]\\s*)(?:(?:Bearer|Basic)\\s+)?(?:\"[^\"]*\"|'[^']*'|[^\\s,;})]+)");

  /** 单条异常状态消息最大字符数。 */
  private static final int MAX_ERROR_MESSAGE_CHARS = 4096;

  private SafeErrorRecorder() {}

  /**
   * 仅剥离文本中的运行凭据，保留上游参数错误、状态描述与业务诊断内容。
   *
   * @param message 原始异常文本
   * @return 过滤凭据后的文本
   */
  public static String scrubCredentialsOnly(String message) {
    if (StringUtils.isEmpty(message)) {
      return "";
    }
    String safe = HEADER_CREDENTIALS.matcher(message).replaceAll("$1" + REDACTED);
    safe = TraceText.scrub(safe);
    safe = EXTRA_KEYS.matcher(safe).replaceAll(REDACTED);
    return TraceText.limit(safe, MAX_ERROR_MESSAGE_CHARS);
  }

  /**
   * 将异常安全写入指定 Span，不调用裸 {@code recordException} 避免堆栈和上游原始响应体泄露凭据。
   *
   * @param span 目标 Span
   * @param failure 捕获到的异常
   */
  public static void recordError(Span span, Throwable failure) {
    if (span == null || failure == null) {
      return;
    }
    String errorType = failure.getClass().getSimpleName();
    String summary = buildSafeSummary(failure, errorType);
    span.setStatus(StatusCode.ERROR, summary);
    span.setAttribute(ATTR_LEVEL, LEVEL_ERROR);
    span.setAttribute(ATTR_ERROR_TYPE, errorType);
    span.setAttribute(ATTR_STATUS_MESSAGE, summary);
    attachStructuredDiagnostics(span, failure);
  }

  private static String buildSafeSummary(Throwable failure, String errorType) {
    String raw = failure.getMessage();
    if (StringUtils.isBlank(raw)) {
      Throwable cause = failure.getCause();
      raw = cause == null ? null : cause.getMessage();
    }
    String safeMessage = scrubCredentialsOnly(raw);
    return safeMessage.isEmpty() ? errorType : errorType + ": " + safeMessage;
  }

  private static void attachStructuredDiagnostics(Span span, Throwable failure) {
    String errorCode = null;
    Integer httpStatus = null;
    String termination = null;
    List<Throwable> chain = ExceptionUtils.getThrowableList(failure);
    int limit = Math.min(chain.size(), 8);
    for (int depth = 0; depth < limit; depth++) {
      Throwable current = chain.get(depth);
      if (errorCode == null && current instanceof BusinessException business) {
        errorCode = business.getCode().getCode();
      }
      if (termination == null && current instanceof IncompleteModelOutputException incomplete) {
        termination = incomplete.getReason().name();
      }
      if (httpStatus == null) {
        httpStatus = extractHttpStatus(current);
      }
    }
    if (errorCode != null) {
      span.setAttribute(ATTR_META_ERROR_CODE, errorCode);
    }
    if (httpStatus != null) {
      span.setAttribute(ATTR_META_HTTP_STATUS, httpStatus.longValue());
    }
    if (termination != null) {
      span.setAttribute(ATTR_META_TERMINATION, termination);
    }
  }

  private static Integer extractHttpStatus(Throwable error) {
    if (error instanceof ApiException google) {
      return google.code();
    }
    if (error instanceof OpenAIServiceException openai) {
      return openai.statusCode();
    }
    if (error instanceof ModelHttpException model) {
      return model.getStatusCode();
    }
    return null;
  }
}
