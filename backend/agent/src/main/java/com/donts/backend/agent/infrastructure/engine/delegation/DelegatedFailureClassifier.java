package com.donts.backend.agent.infrastructure.engine.delegation;

import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.Reason;
import com.donts.backend.agent.domain.task.model.DelegatedErrorCode;
import com.donts.backend.agent.infrastructure.execution.task.ModelGateTimeoutException;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.google.genai.errors.ApiException;
import com.google.genai.errors.GenAiIOException;
import com.openai.errors.OpenAIIoException;
import com.openai.errors.OpenAIServiceException;
import io.agentscope.core.model.ModelHttpException;
import java.net.SocketTimeoutException;
import java.net.http.HttpTimeoutException;
import java.util.List;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeoutException;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.exception.ExceptionUtils;

/**
 * 将子 Agent 运行期间捕获的异常归类为公开错误码、脱敏中文说明与安全技术诊断行，绝不泄漏原始凭据或内部消息。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class DelegatedFailureClassifier {
  /**
   * 异常链最大回溯深度，防止循环引用导致无限遍历。
   */
  private static final int MAX_DEPTH = 16;

  /**
   * 预算耗尽时的面向用户中文诊断文案。
   */
  private static final String BUDGET_EXHAUSTED_MESSAGE = "父任务本轮可用预算已耗尽，子任务提前停止。";

  /**
   * 上游模型服务返回异常状态时的面向用户中文诊断文案。
   */
  private static final String MODEL_SERVICE_ERROR_MESSAGE = "模型服务返回异常响应，未能完成本子任务。";

  /**
   * 诊断行中业务错误码的前缀标识。
   */
  private static final String CODE_PREFIX = "code=";

  /**
   * 诊断行中 HTTP 状态码的前缀标识。
   */
  private static final String STATUS_PREFIX = "status=";

  /**
   * 结合异常链与预算标记生成结构化失败诊断。
   *
   * @param error 捕获到的根异常
   * @param budgetExhausted 工具或模型调用是否已触发预算耗尽
   * @return 结构化错误码、脱敏中文提示与技术诊断行
   */
  static ClassifiedFailure classify(Throwable error, boolean budgetExhausted) {
    if (budgetExhausted) {
      return new ClassifiedFailure(
          DelegatedErrorCode.BUDGET_EXHAUSTED,
          BUDGET_EXHAUSTED_MESSAGE,
          diagnostic(
              DelegatedErrorCode.BUDGET_EXHAUSTED,
              error,
              CODE_PREFIX + ErrorCode.AGENT_BUDGET_EXHAUSTED.getCode()));
    }
    List<Throwable> causes = ExceptionUtils.getThrowableList(error);
    int limit = Math.min(causes.size(), MAX_DEPTH);
    for (int i = 0; i < limit; i++) {
      ClassifiedFailure matched = matchSingle(causes.get(i));
      if (matched != null) {
        return matched;
      }
    }
    return new ClassifiedFailure(
        DelegatedErrorCode.INTERNAL_ERROR,
        "子任务执行遇到内部异常，已终止该分支。",
        diagnostic(DelegatedErrorCode.INTERNAL_ERROR, error, null));
  }

  private static ClassifiedFailure matchSingle(Throwable cause) {
    if (cause instanceof ModelGateTimeoutException || cause instanceof RejectedExecutionException) {
      return new ClassifiedFailure(
          DelegatedErrorCode.MODEL_GATE_TIMEOUT,
          "模型并发等待队列超时或已满，请稍后重试该子任务。",
          diagnostic(DelegatedErrorCode.MODEL_GATE_TIMEOUT, cause, null));
    }
    if (cause instanceof BusinessException business) {
      return matchBusiness(business);
    }
    if (cause instanceof IncompleteModelOutputException incomplete) {
      return matchIncomplete(incomplete);
    }
    if (cause instanceof TimeoutException
        || cause instanceof SocketTimeoutException
        || cause instanceof HttpTimeoutException) {
      return new ClassifiedFailure(
          DelegatedErrorCode.TIMEOUT,
          "子任务执行超过时间限制，未能完成全部步骤。",
          diagnostic(DelegatedErrorCode.TIMEOUT, cause, null));
    }
    return matchProviderError(cause);
  }

  private static ClassifiedFailure matchBusiness(BusinessException business) {
    ErrorCode code = business.getCode();
    if (code == ErrorCode.AGENT_BUDGET_EXHAUSTED) {
      return new ClassifiedFailure(
          DelegatedErrorCode.BUDGET_EXHAUSTED,
          BUDGET_EXHAUSTED_MESSAGE,
          diagnostic(DelegatedErrorCode.BUDGET_EXHAUSTED, business, CODE_PREFIX + code.getCode()));
    }
    if (code == ErrorCode.AGENT_SCOPE_REQUIRED) {
      return new ClassifiedFailure(
          DelegatedErrorCode.MODEL_ERROR,
          "子任务上下文超出当前模型窗口限制，请缩小背景或拆分目标。",
          diagnostic(DelegatedErrorCode.MODEL_ERROR, business, CODE_PREFIX + code.getCode()));
    }
    if (code == ErrorCode.RATE_LIMITED || code == ErrorCode.DEPENDENCY_UNAVAILABLE) {
      return new ClassifiedFailure(
          DelegatedErrorCode.MODEL_ERROR,
          "上游模型服务限流或暂时不可用，未能完成本子任务。",
          diagnostic(DelegatedErrorCode.MODEL_ERROR, business, CODE_PREFIX + code.getCode()));
    }
    return null;
  }

  private static ClassifiedFailure matchIncomplete(IncompleteModelOutputException incomplete) {
    Reason reason = incomplete.getReason();
    String detail = "reason=" + (reason == null ? "unknown" : reason.name());
    if (reason == Reason.REQUEST_TIMEOUT) {
      return new ClassifiedFailure(
          DelegatedErrorCode.TIMEOUT,
          "子任务模型请求超过时间限制，未能完成全部步骤。",
          diagnostic(DelegatedErrorCode.TIMEOUT, incomplete, detail));
    }
    return new ClassifiedFailure(
        DelegatedErrorCode.MODEL_ERROR,
        "模型输出中断或未正常收束，未能获得完整答复。",
        diagnostic(DelegatedErrorCode.MODEL_ERROR, incomplete, detail));
  }

  private static ClassifiedFailure matchProviderError(Throwable cause) {
    if (cause instanceof OpenAIServiceException openai) {
      return new ClassifiedFailure(
          DelegatedErrorCode.MODEL_ERROR,
          MODEL_SERVICE_ERROR_MESSAGE,
          diagnostic(DelegatedErrorCode.MODEL_ERROR, openai, STATUS_PREFIX + openai.statusCode()));
    }
    if (cause instanceof ApiException google) {
      return new ClassifiedFailure(
          DelegatedErrorCode.MODEL_ERROR,
          MODEL_SERVICE_ERROR_MESSAGE,
          diagnostic(DelegatedErrorCode.MODEL_ERROR, google, STATUS_PREFIX + google.code()));
    }
    if (cause instanceof ModelHttpException http) {
      return new ClassifiedFailure(
          DelegatedErrorCode.MODEL_ERROR,
          MODEL_SERVICE_ERROR_MESSAGE,
          diagnostic(DelegatedErrorCode.MODEL_ERROR, cause, STATUS_PREFIX + http.getStatusCode()));
    }
    if (cause instanceof OpenAIIoException || cause instanceof GenAiIOException) {
      return new ClassifiedFailure(
          DelegatedErrorCode.MODEL_ERROR,
          "模型网络连接中断，未能完成本子任务。",
          diagnostic(DelegatedErrorCode.MODEL_ERROR, cause, null));
    }
    return null;
  }

  private static String diagnostic(DelegatedErrorCode code, Throwable error, String extra) {
    String typeName = error == null ? "UnknownError" : error.getClass().getSimpleName();
    String raw =
        StringUtils.isBlank(extra)
            ? code.getCode() + ": " + typeName
            : code.getCode() + ": " + typeName + "(" + extra + ")";
    return TraceText.limit(TraceText.scrub(raw), 500);
  }

  /**
   * 分类后的子任务失败摘要。
   *
   * @param code 公开错误码枚举
   * @param userMessage 面向用户的脱敏中文诊断
   * @param diagnostic 脱敏技术诊断行
   */
  record ClassifiedFailure(DelegatedErrorCode code, String userMessage, String diagnostic) {}
}
