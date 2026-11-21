package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 收集材料分类，稳定编码用于持久化及协议，不依赖枚举名称。
 */
@Getter
@RequiredArgsConstructor
public enum CaptureKind {
  /**
   * 想法与随手笔记。
   */
  NOTE("note", "想法"),
  /**
   * 网页链接卡片。
   */
  LINK("link", "链接"),
  /**
   * 带来源链接的文字摘录。
   */
  QUOTE("quote", "摘录"),
  /**
   * 纯图片或附件收集。
   */
  IMAGE("image", "图片");

  /**
   * 持久化和协议使用的稳定小写编码。
   */
  private final String code;

  /**
   * 业务分类的中文含义。
   */
  private final String desc;

  public static CaptureKind fromCode(String code) {
    for (CaptureKind value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
