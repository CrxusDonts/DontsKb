package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/**
 * 任务工作区自动采集或主动发布的不可变产物视图。
 *
 * @param id 产物记录标识
 * @param relativePath 相对工作区路径
 * @param workspacePath 沙箱内完整相对路径
 * @param fileName 文件名
 * @param role 产物角色：output（交付物）或 source（脚本/源码）
 * @param contentType 媒体类型
 * @param size 字节大小
 * @param sha256 SHA-256 摘要
 * @param assetId 持久化私有资产标识
 * @param sourceKind 采集来源：auto_scan 或 explicit
 * @param promotedCodeArtifactId 若已固化为正式代码作品则记录其 artifactId
 * @param createdAt 首次同步时间
 * @param updatedAt 最近更新时间
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.ALWAYS)
public record WorkspaceOutputView(
    String id,
    String relativePath,
    String workspacePath,
    String fileName,
    String role,
    String contentType,
    long size,
    String sha256,
    String assetId,
    String sourceKind,
    String promotedCodeArtifactId,
    Instant createdAt,
    Instant updatedAt) {}
