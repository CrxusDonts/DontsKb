package com.donts.backend.application.search.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 跨业务全局搜索的资源范围；仅在应用边界解析协议编码，内部统一使用明确枚举值。
 */
@Getter
@RequiredArgsConstructor
public enum SearchScope {
  /**
   * 只检索知识库文档。
   */
  DOCUMENTS("documents", "文档"),

  /**
   * 只检索收集箱材料。
   */
  CAPTURES("captures", "收集"),

  /**
   * 合并所有支持的业务资源。
   */
  ALL("all", "全部");

  /**
   * 公开接口未显式传入范围时沿用的默认编码。
   */
  public static final String DEFAULT_CODE = "all";

  /**
   * 请求参数与游标指纹使用的稳定小写编码。
   */
  private final String code;

  /**
   * 资源范围的中文业务说明。
   */
  private final String desc;

  /**
   * 按协议编码解析全局搜索范围，空值或非法值均拒绝请求。
   *
   * @param raw 客户端提交的范围编码
   * @return 解析后的检索范围枚举
   */
  public static SearchScope fromCode(String raw) {
    for (SearchScope scope : values()) {
      if (scope.code.equals(raw)) {
        return scope;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
