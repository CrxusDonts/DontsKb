package com.donts.backend.agent.infrastructure.persistence.memory;

/**
 * 已由持久化用户原话核对的偏好观察。
 *
 * @param topic 稳定主题
 * @param scope 应用范围
 * @param assertion 用于识别相同候选的分组建议
 * @param quote 核对通过的原句
 */
record PreparedPreference(String topic, String scope, String assertion, String quote) {
  @Override
  public String toString() {
    return "PreparedPreference[redacted]";
  }
}
