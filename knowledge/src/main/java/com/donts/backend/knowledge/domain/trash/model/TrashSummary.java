package com.donts.backend.knowledge.domain.trash.model;

import java.time.Instant;

/**
 * 不加载正文的回收站列表项。
 *
 * @param id        文档标识
 * @param title     当前标题
 * @param revision  当前修订，恢复时作为并发保护输入
 * @param trashedAt 文档移入回收站的服务端时刻
 */
public record TrashSummary(String id, String title, long revision, Instant trashedAt) {}
