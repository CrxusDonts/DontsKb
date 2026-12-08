package com.donts.backend.knowledge.api.dto;

import java.time.Instant;

/**
 * 回收站中的单篇文档摘要视图。
 *
 * @param id        文档标识
 * @param title     当前标题
 * @param revision  当前修订号，恢复时用作乐观锁基准修订
 * @param trashedAt 移入回收站的服务端时刻
 */
public record TrashedDocumentView(String id, String title, long revision, Instant trashedAt) {}
