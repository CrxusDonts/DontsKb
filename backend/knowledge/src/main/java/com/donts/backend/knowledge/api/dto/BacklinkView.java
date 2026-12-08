package com.donts.backend.knowledge.api.dto;

/**
 * 当前归属活动页面之间的入站反向链接视图。
 *
 * @param sourceDocumentId 来源页面标识
 * @param sourceTitle      来源页面当前标题
 * @param sourceExcerpt    源块上下文摘录
 * @param sourceBlockId    来源块标识
 * @param targetBlockId    可选的目标块标识
 */
public record BacklinkView(
    String sourceDocumentId,
    String sourceTitle,
    String sourceExcerpt,
    String sourceBlockId,
    String targetBlockId) {}
