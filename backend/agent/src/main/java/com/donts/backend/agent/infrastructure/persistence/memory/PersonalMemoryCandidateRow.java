package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.PreferenceCandidate;
import java.time.Instant;
import lombok.Builder;

/**
 * 含更新时间字段的生效个人记忆持久化投影，供混合检索同分排序与候选投影使用。
 *
 * @param id 稳定偏好标识
 * @param revision 当前修订号
 * @param topic 稳定主题词
 * @param scope 适用范围，全局为空
 * @param content 偏好正文
 * @param updatedAt 最后更新时间
 */
@Builder
record PersonalMemoryCandidateRow(
    String id, long revision, String topic, String scope, String content, Instant updatedAt) {
  /** 转换为面向模型工具的轻量候选视图。 */
  PreferenceCandidate candidate() {
    return new PreferenceCandidate(id, revision, topic, scope, content);
  }
}
