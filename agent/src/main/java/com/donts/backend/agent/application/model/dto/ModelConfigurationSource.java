package com.donts.backend.agent.application.model.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 模型设置视图中的配置来源。
 */
@Getter
@RequiredArgsConstructor
public enum ModelConfigurationSource {
  /**
   * 个人自定义模型配置。
   */
  PERSONAL("personal", "个人自定义模型配置"),
  /**
   * 服务端部署默认模型配置。
   */
  DEPLOYMENT("deployment", "服务端部署默认模型配置");

  /**
   * 公开视图沿用的稳定来源编码。
   */
  private final String code;

  /**
   * 配置来源的中文说明。
   */
  private final String desc;

  /**
   * 将来源编码解析为枚举。
   *
   * @param code 来源编码
   * @return 对应的模型配置来源
   */
  public static ModelConfigurationSource fromCode(String code) {
    for (ModelConfigurationSource source : values()) {
      if (source.code.equals(code)) {
        return source;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
