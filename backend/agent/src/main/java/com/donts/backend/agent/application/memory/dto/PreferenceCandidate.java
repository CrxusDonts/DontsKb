package com.donts.backend.agent.application.memory.dto;

/** 本人当前生效的偏好，仅包含语义比对及修订校验所需的字段。
 *
 * @param id 稳定偏好标识
 * @param revision 当前修订号
 * @param topic 稳定主题词
 * @param scope 适用范围，全局为空
 * @param content 已保存的偏好正文
 */
public record PreferenceCandidate(
    String id, long revision, String topic, String scope, String content) {
  @Override
  public String toString() {
    return "PreferenceCandidate[redacted]";
  }
}
