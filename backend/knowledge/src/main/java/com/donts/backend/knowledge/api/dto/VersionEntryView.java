package com.donts.backend.knowledge.api.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 文档历史修订摘要项（包含可选手工检查点标记）。
 *
 * @param revision             快照修订号
 * @param title                快照标题
 * @param savedAt              快照保存时刻
 * @param contentSchemaVersion 正文协议版本
 * @param checkpointedAt       手工标记为检查点的时刻，未标记时为 null
 * @param summary              检查点说明，未标记时为 null
 */
@Builder
public record VersionEntryView(
    long revision,
    String title,
    Instant savedAt,
    int contentSchemaVersion,
    Instant checkpointedAt,
    String summary) {}
