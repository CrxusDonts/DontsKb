package com.donts.backend.agent.application.memory.dto;

/** 尚待另一独立任务印证的既有偏好；key 是持久化分组指纹，quote 来自原任务用户消息。
 *
 * @param key 分组指纹
 * @param topic 此前识别的主题
 * @param scope 此前识别的适用范围
 * @param quote 此前用户原句
 */
public record PendingPreferenceCandidate(String key, String topic, String scope, String quote) {
  @Override
  public String toString() {
    return "PendingPreferenceCandidate[redacted]";
  }
}
