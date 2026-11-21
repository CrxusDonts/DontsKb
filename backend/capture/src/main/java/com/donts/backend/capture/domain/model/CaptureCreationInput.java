package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.HashSet;
import java.util.List;
import lombok.Builder;

/**
 * 创建收集卡片的已校验不可变命令。
 *
 * @param clientOperationId 客户端幂等操作 UUID
 * @param rawText           原始材料文本，最多 20000 码点；存在来源 URL 或附件时可为空
 * @param sourceUrl         安全 HTTP(S) 来源 URL，无用户信息；原文为纯 URL 时自动识别
 * @param title             可选用户标题，最多 300 码点
 * @param entry             可选首条轻追记正文，最多 10000 码点
 * @param tags              初始用户标签列表，最多 20 个且大小写无关去重
 * @param assetIds          初始附件列表，最多 20 个且不可重复
 * @param clientSnapshot    可选扩展直传网页快照草稿，仅允许在存在 sourceUrl 时提供
 */
@Builder
public record CaptureCreationInput(
    String clientOperationId,
    String rawText,
    String sourceUrl,
    String title,
    String entry,
    List<String> tags,
    List<String> assetIds,
    ClientSnapshotDraft clientSnapshot) {
  public CaptureCreationInput {
    clientOperationId = CaptureValidation.id(clientOperationId);
    rawText = rawText == null ? "" : rawText;
    CaptureValidation.text(rawText, CaptureValidation.MAX_RAW_TEXT_CODE_POINTS);
    title = CaptureValidation.optionalText(title, CaptureValidation.MAX_TITLE_CODE_POINTS);
    entry = CaptureValidation.optionalText(entry, CaptureValidation.MAX_ENTRY_CODE_POINTS);
    if (sourceUrl != null) {
      String stripped = sourceUrl.strip();
      if (stripped.isEmpty()) {
        sourceUrl = null;
      } else {
        if (!CaptureValidation.safeSourceUrl(stripped)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        sourceUrl = stripped;
      }
    }
    if (sourceUrl == null && CaptureValidation.safeSourceUrl(rawText.strip())) {
      sourceUrl = rawText.strip();
    }
    if (clientSnapshot != null) {
      if (!clientSnapshot.hasAnyContent()) {
        clientSnapshot = null;
      } else if (sourceUrl == null) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    tags = tags == null ? List.of() : CaptureValidation.normalizeTags(tags);
    assetIds = assetIds == null ? List.of() : assetIds.stream().map(CaptureValidation::id).toList();
    if (assetIds.size() > CaptureValidation.MAX_ASSETS_PER_CAPTURE
        || new HashSet<>(assetIds).size() != assetIds.size()
        || (rawText.isBlank() && sourceUrl == null && assetIds.isEmpty())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
