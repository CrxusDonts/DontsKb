package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Builder;

/**
 * 浏览器扩展创建卡片时随附提交的网页快照草稿。
 *
 * @param title            网页标题，最多 300 码点
 * @param description      网页摘要描述，最多 2000 码点
 * @param siteName         站点名称，最多 200 码点
 * @param author           作者名称，最多 200 码点
 * @param coverImageUrl    封面图片公开 HTTP(S) 地址，后台异步安全下载
 * @param readableMarkdown 扩展侧已提取的主文 Markdown，最多 120000 字符
 */
@Builder
public record ClientSnapshotDraft(
    String title,
    String description,
    String siteName,
    String author,
    String coverImageUrl,
    String readableMarkdown) {
  public ClientSnapshotDraft {
    title = CaptureValidation.optionalText(title, 300);
    description = CaptureValidation.optionalText(description, 2000);
    siteName = CaptureValidation.optionalText(siteName, 200);
    author = CaptureValidation.optionalText(author, 200);
    if (coverImageUrl != null) {
      String trimmed = coverImageUrl.strip();
      if (trimmed.isEmpty()) {
        coverImageUrl = null;
      } else {
        if (!CaptureValidation.safeSourceUrl(trimmed)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        coverImageUrl = trimmed;
      }
    }
    readableMarkdown =
        CaptureValidation.optionalReadableMarkdown(
            readableMarkdown, CaptureValidation.MAX_READABLE_MARKDOWN_CHARS);
  }

  public boolean hasAnyContent() {
    return title != null
        || description != null
        || siteName != null
        || author != null
        || coverImageUrl != null
        || readableMarkdown != null;
  }

  public boolean hasReadableMarkdown() {
    return readableMarkdown != null;
  }
}
