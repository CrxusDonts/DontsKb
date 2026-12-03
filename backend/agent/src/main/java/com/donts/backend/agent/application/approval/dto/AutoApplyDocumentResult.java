package com.donts.backend.agent.application.approval.dto;

/** Bypass 模式下自动应用文档提案的执行结果。 */
public enum AutoApplyDocumentResult {
  /** 已成功落库并生成权威回执。 */
  APPLIED,
  /** 基准修订已漂移，已标记提案冲突并作废同任务其余待批提案。 */
  CONFLICTED
}
