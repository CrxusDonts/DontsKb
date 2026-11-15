package com.donts.backend.capture.domain.preview.model;

/**
 * 数据库已认领的单次任务，来源不可变。
 *
 * @param captureId 卡片标识
 * @param ownerId   真实归属
 * @param sourceUrl 原始来源
 * @param leaseId   本次独立租约
 */
public record PreviewJob(String captureId, String ownerId, String sourceUrl, String leaseId) {
  @Override
  public String toString() {
    return "PreviewJob[captureId=" + captureId + ", sourceUrl=REDACTED]";
  }
}
