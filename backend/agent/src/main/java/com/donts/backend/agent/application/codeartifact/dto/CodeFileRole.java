package com.donts.backend.agent.application.codeartifact.dto;

import com.donts.backend.asset.api.placement.ArtifactFileArea;
import com.fasterxml.jackson.annotation.*;
import java.util.Arrays;
import lombok.*;

/**
 * 源码包的固定文件角色。
 */
@Getter
@RequiredArgsConstructor
public enum CodeFileRole {
  /**
   * 源码。
   */
  SOURCE("source", "源码"),
  /**
   * 环境说明。
   */
  ENVIRONMENT("environment", "环境说明"),
  /**
   * 资源。
   */
  RESOURCES("resources", "资源"),
  /**
   * 结果。
   */
  OUTPUTS("outputs", "结果");

  /**
   * 稳定协议编码。
   */
  @JsonValue private final String code;

  /**
   * 展示说明。
   */
  private final String desc;

  @JsonCreator
  public static CodeFileRole from(String code) {
    return Arrays.stream(values())
        .filter(value -> value.code.equals(code))
        .findFirst()
        .orElseThrow(() -> new IllegalArgumentException("Invalid file role"));
  }

  public ArtifactFileArea area() {
    return ArtifactFileArea.valueOf(name());
  }
}
