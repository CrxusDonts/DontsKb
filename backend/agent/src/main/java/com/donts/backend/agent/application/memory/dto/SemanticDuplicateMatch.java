package com.donts.backend.agent.application.memory.dto;

/**
 * 写时语义去重命中的既有生效个人记忆摘要，用于提示前台模型改用更正合并或跳过后台重复写入。
 *
 * @param id 既有个人记忆 UUID
 * @param revision 既有个人记忆当前修订号
 * @param topic 既有个人记忆主题词
 * @param scope 既有个人记忆适用范围，全局偏好为空
 * @param contentExcerpt 既有个人记忆正文摘录
 */
public record SemanticDuplicateMatch(
    String id, long revision, String topic, String scope, String contentExcerpt) {}
