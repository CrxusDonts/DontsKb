package com.donts.backend.capture.domain.preview.model;

import java.time.Instant;

/**
 * 独立于卡片业务修订的普通网页元数据状态。
 *
 * @param captureId 原卡片标识
 * @param status    pending/ready/unavailable
 * @param metadata  真实解析结果，尚未完成或失败时null
 * @param errorCode 有限失败编码，成功时null
 * @param checkedAt 实际完成抓取时刻，pending时null
 */
public record CapturePreview(
    String captureId, String status, WebMetadata metadata, String errorCode, Instant checkedAt) {
  public CapturePreview {
    if (status != null) {
      CapturePreviewStatus.fromCode(status);
    }
  }

  /**
   * 构造网页抓取与解析完成后的就绪预览结果。
   *
   * @param captureId 原卡片标识
   * @param metadata  真实解析的网页元数据
   * @param checkedAt 完成抓取时刻
   * @return 就绪状态预览快照
   */
  public static CapturePreview ready(String captureId, WebMetadata metadata, Instant checkedAt) {
    return new CapturePreview(
        captureId, CapturePreviewStatus.READY.getCode(), metadata, null, checkedAt);
  }

  /**
   * 构造网页抓取失败后的不可用预览结果。
   *
   * @param captureId 原卡片标识
   * @param error     受控有限失败原因
   * @param checkedAt 检查完成时刻
   * @return 不可用状态预览快照
   */
  public static CapturePreview unavailable(
      String captureId, PreviewError error, Instant checkedAt) {
    return new CapturePreview(
        captureId, CapturePreviewStatus.UNAVAILABLE.getCode(), null, error.getCode(), checkedAt);
  }
}
