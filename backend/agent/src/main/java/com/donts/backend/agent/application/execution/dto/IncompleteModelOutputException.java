package com.donts.backend.agent.application.execution.dto;

import lombok.Getter;

/** 模型以明确的不完整状态结束，本次生成结果不可执行。 */
@Getter
public final class IncompleteModelOutputException extends IllegalStateException {
  /** 模型协议中可明确归类为不完整生成的终止原因。 */
  public enum Reason {
    /** 已用完单次请求的生成上限。 */
    MAX_TOKENS,
    /** 模型生成的函数调用未形成协议要求的完整结构。 */
    MALFORMED_FUNCTION_CALL,
    /** 模型生成了本次请求不接受的函数调用。 */
    UNEXPECTED_TOOL_CALL
  }

  /** 安全的终止原因，值只能来自固定枚举。 */
  private final Reason reason;

  /** 提供方流在结束前确实携带了未完成的工具调用。 */
  private final boolean toolOutput;

  public IncompleteModelOutputException(Reason reason) {
    this(reason, false);
  }

  public IncompleteModelOutputException(Reason reason, boolean toolOutput) {
    super("Model output did not complete");
    this.reason = reason;
    this.toolOutput = toolOutput;
  }
}
