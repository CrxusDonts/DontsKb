package com.donts.backend.knowledge.infrastructure.persistence.history;

import java.time.Instant;

/**
 * 历史表的只读持久化结果，JSON 在适配器中转换为正文对象。
 *
 * @param documentId  归属校验后的文档标识
 * @param revision    历史修订号
 * @param title       历史标题
 * @param contentJson PostgreSQL JSONB 输出的正文字符串
 * @param savedAt     历史保存时刻
 */
public record HistoryRow(
    String documentId, long revision, String title, String contentJson, Instant savedAt) {}
