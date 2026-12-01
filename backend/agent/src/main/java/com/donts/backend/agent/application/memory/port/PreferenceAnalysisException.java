package com.donts.backend.agent.application.memory.port;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/** 后台分析失败的安全分类，不保留模型参数、凭据或第三方报错正文。 */
public final class PreferenceAnalysisException extends RuntimeException {
  @Getter
  @RequiredArgsConstructor
  public enum Reason {
    /** 来源任务与当前会话没有共同的可用模型。 */
    MODEL_UNAVAILABLE("model_unavailable", "来源任务的模型已不可用"),
    /** 推理、响应协议或输入预算导致本次未完成。 */
    MODEL_FAILED("model_failed", "本次分析未能完成");

    /** 可供作业记录的失败分类。 */
    private final String code;

    /** 安全的失败说明。 */
    private final String desc;
  }

  /** 可供后台作业判断处理策略的失败类别。 */
  private final Reason reason;

  public PreferenceAnalysisException(Reason reason) {
    super(reason.getCode());
    this.reason = reason;
  }

  public Reason reason() {
    return reason;
  }
}
