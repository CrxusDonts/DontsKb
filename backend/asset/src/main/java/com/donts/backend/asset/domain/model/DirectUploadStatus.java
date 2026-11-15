package com.donts.backend.asset.domain.model;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

@Getter
@RequiredArgsConstructor
public enum DirectUploadStatus {
  /**
   * 尚未完成完整性确认，不可作为已发布附件使用。
   */
  PENDING("pending", "等待上传确认"),
  /**
   * 已原子发布附件，后续重试仅返回同一元数据。
   */
  COMPLETED("completed", "已完成"),
  /**
   * 已被过期清理认领，禁止再次确认。
   */
  DELETING("deleting", "正在清理");

  /**
   * 持久化与公开协议使用的稳定编码。
   */
  private final String code;

  /**
   * 状态的中文业务含义。
   */
  private final String desc;

  public static DirectUploadStatus fromCode(String code) {
    for (DirectUploadStatus status : values()) {
      if (status.code.equals(code)) return status;
    }
    throw new IllegalStateException("附件上传状态不合法");
  }
}
