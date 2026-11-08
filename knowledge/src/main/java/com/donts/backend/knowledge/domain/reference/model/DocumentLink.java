package com.donts.backend.knowledge.domain.reference.model;

/**
 * 从权威正文提取的当前链接，不因为目标缺失而改变正文。
 *
 * @param sourceBlockId    实际包含链接的源块
 * @param targetDocumentId 目标文档UUID
 * @param targetBlockId    可选的目标块
 * @param sourceExcerpt    源块最多180码点的上下文
 */
public record DocumentLink(
    String sourceBlockId, String targetDocumentId, String targetBlockId, String sourceExcerpt) {}
