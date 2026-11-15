package com.donts.backend.capture.domain.preview.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 网页元数据预览任务与展示状态，对外和持久化仅使用稳定编码。
 */
@Getter
@RequiredArgsConstructor
public enum CapturePreviewStatus {
  /**
   * 已入队等待背景抓取。
   */
  PENDING("pending", "等待抓取"),
  /**
   * 网页抓取和解析完成，元数据可用。
   */
  READY("ready", "已就绪"),
  /**
   * 网页未返回合法页面或策略禁止抓取。
   */
  UNAVAILABLE("unavailable", "不可用");

  /**
   * 持久化和协议使用的稳定小写编码。
   */
  private final String code;

  /**
   * 预览状态的中文含义。
   */
  private final String desc;

  /**
   * 解析存储或协议中的预览状态编码。
   *
   * @param code 预览状态编码
   * @return 对应的预览状态枚举
   */
  public static CapturePreviewStatus fromCode(String code) {
    for (CapturePreviewStatus value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
