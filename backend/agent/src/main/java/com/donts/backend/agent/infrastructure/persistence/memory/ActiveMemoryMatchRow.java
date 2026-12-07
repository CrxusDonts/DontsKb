package com.donts.backend.agent.infrastructure.persistence.memory;

import lombok.Builder;

/**
 * 写时语义去重查询返回的生效个人记忆摘要行（含 {@code preference_key} 以便排除同键更新路径）。
 *
 * @param id 个人记忆 UUID
 * @param revision 当前修订号
 * @param preferenceKey 规范化后的偏好唯一键
 * @param topic 偏好主题词
 * @param scope 偏好适用范围，全局为空
 * @param content 偏好规则正文
 */
@Builder
record ActiveMemoryMatchRow(
    String id, long revision, String preferenceKey, String topic, String scope, String content) {}
