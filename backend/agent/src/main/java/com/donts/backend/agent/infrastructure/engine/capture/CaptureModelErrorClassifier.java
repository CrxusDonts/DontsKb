package com.donts.backend.agent.infrastructure.engine.capture;

import com.openai.errors.OpenAIServiceException;
import io.agentscope.core.model.ModelHttpException;
import java.net.SocketTimeoutException;
import java.net.http.HttpTimeoutException;
import java.nio.channels.ClosedByInterruptException;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeoutException;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.exception.ExceptionUtils;

/**
 * 收集卡片后台理解模型调用异常的归类与回退判定器。
 *
 * <p>集中识别线程中断、采样温度/工具调用/多模态图片参数不受支持等可降级错误，并将不可回退的上游异常映射为固定受控错误码。
 */
final class CaptureModelErrorClassifier {
  /**
   * 纯图片卡片且模型不支持视觉输入时的受控错误码。
   */
  static final String ERROR_VISION_UNSUPPORTED = "vision_unsupported";

  /**
   * 模型请求超时时的受控错误码。
   */
  static final String ERROR_MODEL_TIMEOUT = "model_timeout";

  /**
   * 模型认证或授权失败时的受控错误码。
   */
  static final String ERROR_MODEL_AUTH_FAILED = "model_auth_failed";

  /**
   * 模型触发速率限制时的受控错误码。
   */
  static final String ERROR_MODEL_RATE_LIMITED = "model_rate_limited";

  /**
   * 模型服务调用失败时的通用受控错误码。
   */
  static final String ERROR_MODEL_REQUEST_FAILED = "model_request_failed";

  /**
   * 中文不支持能力错误匹配词。
   */
  private static final String UNSUPPORTED_ZH = "不支持";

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

  private CaptureModelErrorClassifier() {}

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
    for (Throwable cause : ExceptionUtils.getThrowableList(error)) {
      if (cause instanceof InterruptedException || cause instanceof ClosedByInterruptException) {
        return true;
      }
    }
    return false;
  }

  /**
   * 判断上游错误是否表明当前模型不支持多模态图片输入。
   *
   * @param error 捕获到的异常
   * @return 可判定为图片输入不受支持时返回 true
   */
  static boolean isImageUnsupportedError(Throwable error) {
    Integer statusCode = extractStatusCode(error);
    if (statusCode != null && statusCode != 400 && statusCode != 415 && statusCode != 422) {
      return false;
    }
    String details = collectErrorDetails(error);
    if (containsAny(details, VISION_ERROR_PHRASES)) {
      return true;
    }
    boolean mentionsVision =
        details.contains("image") || details.contains("vision") || details.contains("图片");
    return mentionsVision && containsAny(details, UNSUPPORTED_VERBS);
  }

  /**
   * 判断上游错误是否表明当前模型不支持显式下发 {@code temperature} 参数。
   *
   * @param error 捕获到的异常
   * @return 可判定为采样温度参数不受支持时返回 true
   */
  static boolean isTemperatureUnsupportedError(Throwable error) {
    Integer statusCode = extractStatusCode(error);
    if (statusCode != null && statusCode != 400 && statusCode != 422) {
      return false;
    }
    String details = collectErrorDetails(error);
    if (!details.contains("temperature")) {
      return false;
    }
    return containsAny(details, UNSUPPORTED_VERBS) || details.contains(UNSUPPORTED_ZH);
  }

  /**
   * 判断上游错误是否表明当前模型不支持工具调用。
   *
   * @param error 捕获到的异常
   * @return 可判定为工具调用不受支持时返回 true
   */
  static boolean isToolUnsupportedError(Throwable error) {
    Integer statusCode = extractStatusCode(error);
    if (statusCode != null && statusCode != 400 && statusCode != 422) {
      return false;
    }
    String details = collectErrorDetails(error);
    if (containsAny(details, TOOL_ERROR_PHRASES)) {
      return true;
    }
    boolean mentionsTools =
        details.contains("tool") || details.contains("function") || details.contains("工具");
    if (!mentionsTools) {
      return false;
    }
    return containsAny(details, UNSUPPORTED_VERBS) || details.contains(UNSUPPORTED_ZH);
  }

  /**
   * 将不可回退的模型异常归类为固定受控错误码。
   *
   * @param error 捕获到的异常
   * @return 固定受控错误码
   */
  static String classifyFailure(Throwable error) {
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

  /**
   * 从异常因果链提取上游 HTTP 状态码。
   *
   * @param error 捕获到的异常
   * @return 上游状态码，缺失时返回 null
   */
  static Integer extractStatusCode(Throwable error) {
    for (Throwable cause : ExceptionUtils.getThrowableList(error)) {
      if (cause instanceof ModelHttpException httpError && httpError.getStatusCode() != null) {
        return httpError.getStatusCode();
      }
      if (cause instanceof OpenAIServiceException serviceError) {
        return serviceError.statusCode();
      }
    }
    return null;
  }

  private static boolean hasTimeoutCause(Throwable error) {
    for (Throwable cause : ExceptionUtils.getThrowableList(error)) {
      if (cause instanceof TimeoutException
          || cause instanceof SocketTimeoutException
          || cause instanceof HttpTimeoutException) {
        return true;
      }
    }
    return false;
  }

  private static String collectErrorDetails(Throwable error) {
    StringBuilder out = new StringBuilder();
    for (Throwable cause : ExceptionUtils.getThrowableList(error)) {
      if (StringUtils.isNotBlank(cause.getMessage())) {
        out.append(cause.getMessage().toLowerCase(Locale.ROOT)).append(' ');
      }
      if (cause instanceof OpenAIServiceException serviceError) {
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
    }
    return out.toString();
  }

  private static boolean containsAny(String details, List<String> phrases) {
    for (String phrase : phrases) {
      if (details.contains(phrase)) {
        return true;
      }
    }
    return false;
  }
}
