package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;

/**
 * 工作区文件树摘要条目。
 *
 * @param relativePath 相对工作区路径
 * @param workspacePath 完整相对路径
 * @param fileName 文件名
 * @param size 字节大小
 * @param contentType 媒体类型
 * @param role 文件角色：output 或 source
 * @param assetId 对应私有资产标识（已同步时非空）
 */
@Builder
@JsonInclude(JsonInclude.Include.ALWAYS)
public record WorkspaceFileEntryView(
    String relativePath,
    String workspacePath,
    String fileName,
    long size,
    String contentType,
    String role,
    String assetId) {}
