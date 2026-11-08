package com.donts.backend.knowledge.domain.document.model;

import java.time.Instant;

/**
 * 有界文档列表项，不加载完整正文。
 *
 * @param id        文档标识
 * @param title     标题
 * @param revision  当前修订
 * @param updatedAt 最近修改时间
 */
public record DocumentSummary(String id, String title, long revision, Instant updatedAt) {}
