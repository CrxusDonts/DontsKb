package com.donts.backend.knowledge.api.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 文档手工关联附件的公开元数据视图。
 *
 * @param id          附件标识
 * @param fileName    文件名
 * @param contentType 规范化媒体类型
 * @param size        原始字节数
 * @param sha256      原始字节 SHA-256 摘要
 * @param createdAt   上传创建时刻
 */
@Builder
public record AttachmentView(
    String id, String fileName, String contentType, long size, String sha256, Instant createdAt) {}
