package com.donts.backend.knowledge.api.dto;

/**
 * 从当前文档正文提取的出站文档引用视图。
 *
 * @param sourceBlockId    包含引用的源块标识
 * @param targetDocumentId 目标文档标识
 * @param targetBlockId    可选的目标块标识
 * @param sourceExcerpt    源块上下文摘录
 */
public record OutboundLinkView(
    String sourceBlockId, String targetDocumentId, String targetBlockId, String sourceExcerpt) {}
