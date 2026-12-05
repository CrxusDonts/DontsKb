package com.donts.backend.agent.application.execution.dto;

import lombok.Getter;
import org.apache.commons.lang3.exception.ExceptionUtils;

/** 模型流未完整结束，本次响应不可执行。 */
@Getter
public final class IncompleteModelOutputException extends IllegalStateException {
  /** 模型协议中可明确归类为不完整生成的终止原因。 */
  public enum Reason {
    /** 已用完单次请求的生成上限。 */
    MAX_TOKENS,
    /** 模型生成的函数调用未形成协议要求的完整结构。 */
    MALFORMED_FUNCTION_CALL,
    /** 模型生成了本次请求不接受的函数调用。 */
    UNEXPECTED_TOOL_CALL,
    /** 截断恢复没有安全的下一步：重复已确认操作、超出查询次数或试图同时写入多项。 */
    RECOVERY_NO_PROGRESS,
    /** 流结束时提供方尚未确认完成。 */
    MISSING_TERMINAL,
    /** 本次模型请求达到本地期限或提供方报告请求超时。 */
    REQUEST_TIMEOUT,
    /** 模型请求在传输过程中断。 */
    TRANSPORT_INTERRUPTED,
    /** 提供方的内容策略阻止了本次响应。 */
    CONTENT_FILTERED,
    /** 提供方报告其他未完成状态。 */
    PROVIDER_INCOMPLETE
  }

  /** 安全的终止原因，值只能来自固定枚举。 */
  private final Reason reason;

  /** 提供方流在结束前已发出工具调用片段。 */
  private final boolean toolOutput;

  /** 单个被截断工具的身份与已完整解码的可选路径，不用于恢复原调用。 */
  private InterruptedTool interruptedTool;

  /**
   * 被丢弃的调用只为恢复策略提供身份。
   *
   * @param name 提供方返回的工具名
   * @param path 已完整解码的可选工作区路径
   */
  public record InterruptedTool(String name, String path) {}

  public void identifyInterruptedTool(String name, String path) {
    interruptedTool = new InterruptedTool(name, path);
  }

  /** 用量结算未完成时，当前请求不能触发下一次模型派发。 */
  private boolean usageSettlementFailed;

  public void markUsageSettlementFailed() {
    usageSettlementFailed = true;
  }

  public boolean canReplanAfterTruncation() {
    return reason == Reason.MAX_TOKENS && !usageSettlementFailed;
  }

  public static IncompleteModelOutputException findIn(Throwable failure) {
    return ExceptionUtils.getThrowableList(failure).stream()
        .limit(8)
        .filter(IncompleteModelOutputException.class::isInstance)
        .map(IncompleteModelOutputException.class::cast)
        .findFirst()
        .orElse(null);
  }

  public IncompleteModelOutputException(Reason reason) {
    this(reason, false);
  }

  public IncompleteModelOutputException(Reason reason, boolean toolOutput) {
    super("Model output did not complete");
    this.reason = reason;
    this.toolOutput = toolOutput;
  }
}
