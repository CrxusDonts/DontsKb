package com.donts.backend.agent.application.memory.dto;

import lombok.Builder;

/**
 * 个人记忆变更的权威结构化回执，包含执行状态、目标条目标识/修订号及面向模型的可操作原因说明（不含敏感原话正文）。
 *
 * @param outcome 执行结果枚举
 * @param memoryId 命中的记忆条目 UUID，可为空
 * @param revision 命中条目的当前修订号，可为空
 * @param reason 面向模型的结果或拒绝原因说明
 * @param hint 失败或未变更时的可操作建议，可为空
 */
@Builder(toBuilder = true)
public record PreferenceReceipt(
    PreferenceOutcome outcome, String memoryId, Long revision, String reason, String hint) {
  /** 构造无附加说明的简单回执。 */
  public static PreferenceReceipt of(PreferenceOutcome outcome) {
    return new PreferenceReceipt(outcome, null, null, null, null);
  }

  /** 构造已保存生效的回执。 */
  public static PreferenceReceipt saved(String memoryId, long revision, String reason) {
    return new PreferenceReceipt(PreferenceOutcome.SAVED, memoryId, revision, reason, null);
  }

  /** 构造已记录待复核观察的回执。 */
  public static PreferenceReceipt observed(String reason) {
    return new PreferenceReceipt(PreferenceOutcome.OBSERVED, null, null, reason, null);
  }

  /** 构造同一主题已存在而未变更的回执。 */
  public static PreferenceReceipt unchanged(
      String memoryId, Long revision, String reason, String hint) {
    return new PreferenceReceipt(PreferenceOutcome.UNCHANGED, memoryId, revision, reason, hint);
  }

  /** 构造已撤回条目的回执。 */
  public static PreferenceReceipt forgotten(String memoryId, long revision) {
    return new PreferenceReceipt(
        PreferenceOutcome.FORGOTTEN, memoryId, revision, "已撤回指定个人记忆。", null);
  }

  /** 构造记忆功能已关闭的回执。 */
  public static PreferenceReceipt disabled() {
    return new PreferenceReceipt(
        PreferenceOutcome.DISABLED, null, null, "账号当前已关闭个人记忆功能。", "无需重试，直接告知用户个人记忆功能未开启。");
  }

  /** 构造明确原因与补救建议的拒绝回执。 */
  public static PreferenceReceipt rejected(String reason, String hint) {
    return new PreferenceReceipt(PreferenceOutcome.REJECTED, null, null, reason, hint);
  }
}
