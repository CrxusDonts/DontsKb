package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/**
 * 任务工作区自动采集或主动发布的版本化不可变产物视图。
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
 * @param version 产物修订版本号（从 1 起递增）
 * @param parentOutputId 续改既有产物时的上游来源产物标识，可为空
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
    int version,
    String parentOutputId,
    Instant createdAt,
    Instant updatedAt) {
  public WorkspaceOutputView {
    if (version <= 0) {
      version = 1;
    }
  }
}
