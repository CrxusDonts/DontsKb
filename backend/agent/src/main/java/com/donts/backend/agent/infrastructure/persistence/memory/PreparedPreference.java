package com.donts.backend.agent.infrastructure.persistence.memory;

/**
 * 已由持久化用户原话核对的偏好观察。
 *
 * @param topic 保留可读格式的稳定主题
 * @param normalizedTopic 规范化主题（用于去重键）
 * @param scope 保留可读格式的适用范围，可为空
 * @param normalizedScope 规范化适用范围（用于去重键），可为空
 * @param assertion 将存入长期记忆的清晰规则正文（保留原始大小写与标点）
 * @param normalizedAssertion 规范化断言（用于候选哈希与重复比对）
 * @param quote 从本轮用户原消息中精确匹配到的原始句段
 */
record PreparedPreference(
    String topic,
    String normalizedTopic,
    String scope,
    String normalizedScope,
    String assertion,
    String normalizedAssertion,
    String quote) {
  @Override
  public String toString() {
    return "PreparedPreference[redacted]";
  }
}
