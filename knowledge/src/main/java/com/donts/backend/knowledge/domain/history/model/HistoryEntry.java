package com.donts.backend.knowledge.domain.history.model;

import java.time.Instant;

/**
 * 历史分页摘要；检查点是对已有不可变快照的独立标记，不制造新的正文修订。
 *
 * @param revision             快照修订号，也是读取与恢复时的稳定标识
 * @param title                快照标题
 * @param savedAt              快照保存时刻
 * @param contentSchemaVersion 快照正文版本
 * @param checkpointedAt       首次手工标记时刻，未标记为空
 * @param summary              手工检查点说明，未标记为空
 */
public record HistoryEntry(
    long revision,
    String title,
    Instant savedAt,
    int contentSchemaVersion,
    Instant checkpointedAt,
    String summary) {}
