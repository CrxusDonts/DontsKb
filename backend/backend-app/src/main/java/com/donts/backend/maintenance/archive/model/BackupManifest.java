package com.donts.backend.maintenance.archive.model;

import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * @param version      归档格式版本
 * @param application  新后端协议标识
 * @param createdAt    完成时间
 * @param sourceBucket 原始完整桶标识
 * @param database     成熟pg_dump生成的自定义归档
 * @param objects      完整桶对象清单，含未发布对象
 */
@Builder
public record BackupManifest(
    int version,
    String application,
    Instant createdAt,
    String sourceBucket,
    BackupFileDigest database,
    List<BackupObjectFile> objects) {}
