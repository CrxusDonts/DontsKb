package com.donts.backend.knowledge.api.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 单个不可变历史修订的元信息与可读 Markdown 摘要。
 *
 * @param documentId           文档标识
 * @param revision             快照修订号
 * @param title                快照标题
 * @param savedAt              快照保存时刻
 * @param contentSchemaVersion 正文协议版本
 * @param blockCount           顶层正文块数量
 * @param plainTextLength      纯文本字符长度
 * @param markdown             离线渲染的 Markdown 正文文本
 */
@Builder
public record VersionDetailView(
    String documentId,
    long revision,
    String title,
    Instant savedAt,
    int contentSchemaVersion,
    int blockCount,
    int plainTextLength,
    String markdown) {}
