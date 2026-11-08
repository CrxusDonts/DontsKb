package com.donts.backend.knowledge.domain.reference.model;

/**
 * 当前归属活动页面之间的入站引用。
 *
 * @param sourceDocumentId 来源页面
 * @param sourceTitle      来源页面当前标题
 * @param sourceExcerpt    实际源块的上下文
 * @param sourceBlockId    来源块标识
 * @param targetBlockId    可选的目标块标识
 */
public record Backlink(
    String sourceDocumentId,
    String sourceTitle,
    String sourceExcerpt,
    String sourceBlockId,
    String targetBlockId) {}
