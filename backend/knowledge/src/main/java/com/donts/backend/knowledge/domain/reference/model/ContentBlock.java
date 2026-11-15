package com.donts.backend.knowledge.domain.reference.model;

/**
 * 正文可定位文字块的确定性投影。
 *
 * @param blockId 原生正文中的实际块标识
 * @param text    保留块内文字、资源说明和内部引用标签的纯文本
 */
public record ContentBlock(String blockId, String text) {}
