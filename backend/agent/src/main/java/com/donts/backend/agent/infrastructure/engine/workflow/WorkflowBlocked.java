package com.donts.backend.agent.infrastructure.engine.workflow;

import lombok.Getter;

/** 将失败归到用户可以处理的业务步骤。 */
@Getter
public final class WorkflowBlocked extends RuntimeException {
  /** 对话中使用的稳定失败原因。 */
  private final String code;

  public WorkflowBlocked(String code) {
    super(code);
    this.code = code;
  }
}
