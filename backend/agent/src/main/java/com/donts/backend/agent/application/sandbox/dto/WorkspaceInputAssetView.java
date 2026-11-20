package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;

/**
 * 任务挂载的本地上传输入资产视图，供工作台「输入」视图历史恢复展示。
 *
 * @param assetId 私有资产标识
 * @param fileName 原始展示文件名
 * @param contentType 规范化媒体类型
 * @param size 原始字节数
 * @param sha256 原始字节 SHA-256 摘要
 * @param sandboxPath 投影进沙箱后的可读相对路径（如 inputs/files/data.csv）
 */
@Builder
@JsonInclude(JsonInclude.Include.ALWAYS)
public record WorkspaceInputAssetView(
    String assetId,
    String fileName,
    String contentType,
    long size,
    String sha256,
    String sandboxPath) {}
