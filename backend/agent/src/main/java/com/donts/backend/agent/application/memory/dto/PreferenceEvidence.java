package com.donts.backend.agent.application.memory.dto;

/**
 * 模型给出的偏好分组建议以及来源原句。
 *
 * @param topic 原话包含的稳定主题词
 * @param scope 原话包含的应用范围，明确全局时为空
 * @param assertion 可区分方向的候选聚类值
 * @param quote 用户消息中的完整原句
 */
public record PreferenceEvidence(String topic, String scope, String assertion, String quote) {
  @Override
  public String toString() {
    return "PreferenceEvidence[redacted]";
  }
}
