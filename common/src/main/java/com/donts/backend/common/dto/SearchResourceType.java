package com.donts.backend.common.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 全局搜索支持的资源类型。
 */
@Getter
@RequiredArgsConstructor
public enum SearchResourceType {
  /**
   * 知识库文档资源。
   */
  DOCUMENT("document", "知识文档"),

  /**
   * 收集箱条目资源。
   */
  CAPTURE("capture", "收集卡片");

  /**
   * 对外接口与游标传输使用的稳定资源类型编码。
   */
  private final String code;

  /**
   * 资源类型的中文说明。
   */
  private final String desc;

  /**
   * 将协议或持久化编码解析为资源类型枚举。
   *
   * @param code 协议资源类型编码
   * @return 对应的资源类型枚举
   */
  public static SearchResourceType fromCode(String code) {
    return findByCode(code).orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
  }

  /**
   * 按稳定编码查找匹配的搜索资源类型枚举。
   *
   * @param code 协议资源类型编码
   * @return 匹配的搜索资源类型枚举，未匹配时返回空
   */
  public static Optional<SearchResourceType> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (SearchResourceType type : values()) {
      if (type.code.equals(code)) {
        return Optional.of(type);
      }
    }
    return Optional.empty();
  }
}
