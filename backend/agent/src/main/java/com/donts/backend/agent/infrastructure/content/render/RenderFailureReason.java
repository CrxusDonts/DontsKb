package com.donts.backend.agent.infrastructure.content.render;

import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 远端隔离渲染器报告的受控失败原因。
 */
@Getter
@RequiredArgsConstructor
public enum RenderFailureReason {
  /**
   * 渲染执行超时。
   */
  TIMEOUT("timeout", "渲染执行超时"),

  /**
   * 隔离浏览器进程意外关闭。
   */
  BROWSER_CLOSED("browser_closed", "浏览器意外关闭"),

  /**
   * 隔离镜像内渲染依赖缺失。
   */
  DEPENDENCY_MISSING("dependency_missing", "渲染依赖缺失"),

  /**
   * 遇到当前离线渲染包不支持的图形结构。
   */
  UNSUPPORTED_SHAPE("unsupported_shape", "不支持的图形结构"),

  /**
   * 其他受控渲染失败原因。
   */
  OTHER("other", "其他渲染错误");

  /**
   * 与远端渲染脚本一致的原因编码。
   */
  private final String code;

  /**
   * 失败原因的中文说明。
   */
  private final String desc;

  /**
   * 按远端报告的原因编码查找受控枚举项，未识别编码将被忽略。
   *
   * @param code 原因编码
   * @return 匹配的失败原因
   */
  public static Optional<RenderFailureReason> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (RenderFailureReason reason : values()) {
      if (reason.code.equals(code)) {
        return Optional.of(reason);
      }
    }
    return Optional.empty();
  }
}
