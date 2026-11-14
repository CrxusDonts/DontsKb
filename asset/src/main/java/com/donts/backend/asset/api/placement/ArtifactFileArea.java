package com.donts.backend.asset.api.placement;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/** 不可变作品文件角色。 */
@Getter
@RequiredArgsConstructor
public enum ArtifactFileArea {
  /**
   * 作品源码文件。
   */
  SOURCE("source", "源码"),

  /**
   * 运行环境与依赖配置。
   */
  ENVIRONMENT("environment", "运行环境"),

  /**
   * 作品附带只读资源。
   */
  RESOURCES("resources", "资源"),

  /**
   * 构建或执行输出结果。
   */
  OUTPUTS("outputs", "结果");

  /** 稳定目录。 */
  private final String code;

  /** 展示说明。 */
  private final String desc;
}
