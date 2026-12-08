package com.donts.backend.capture.api.dto;

import java.util.List;
import lombok.Builder;

/**
 * 创建收集卡片的公开命令参数（支持文字想法与网页链接卡片）。
 *
 * @param clientOperationId 可选幂等操作 UUID；缺省时由服务端生成一次性操作标识
 * @param rawText           原始输入文本；提供 sourceUrl 或 assetIds 时可为空
 * @param sourceUrl         可选安全 HTTP(S) 来源 URL
 * @param title             可选用户标题
 * @param entry             可选首条轻追记正文
 * @param tags              可选初始用户标签列表
 * @param assetIds          可选初始附件标识列表
 */
@Builder
public record CreateCaptureCommand(
    String clientOperationId,
    String rawText,
    String sourceUrl,
    String title,
    String entry,
    List<String> tags,
    List<String> assetIds) {
  public CreateCaptureCommand {
    tags = tags == null ? List.of() : List.copyOf(tags);
    assetIds = assetIds == null ? List.of() : List.copyOf(assetIds);
  }
}
