package com.donts.backend.agent.infrastructure.content.render;

import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 远端隔离渲染器报告的受控执行阶段。
 */
@Getter
@RequiredArgsConstructor
public enum RenderStage {
  /**
   * 输入参数解析阶段。
   */
  INPUT("input", "输入解析阶段"),

  /**
   * 隔离浏览器启动阶段。
   */
  BROWSER_START("browser_start", "浏览器启动阶段"),

  /**
   * 浏览器页面初始化阶段。
   */
  PAGE_SETUP("page_setup", "页面初始化阶段"),

  /**
   * Mermaid 离线资源加载阶段。
   */
  MERMAID_LOAD("mermaid_load", "Mermaid 资源加载阶段"),

  /**
   * Mermaid 图形渲染阶段。
   */
  MERMAID_RENDER("mermaid_render", "Mermaid 渲染阶段"),

  /**
   * Draw.io 离线资源加载阶段。
   */
  DRAWIO_LOAD("drawio_load", "Draw.io 资源加载阶段"),

  /**
   * Draw.io 图形渲染阶段。
   */
  DRAWIO_RENDER("drawio_render", "Draw.io 渲染阶段"),

  /**
   * HTML 隔离页面渲染阶段。
   */
  HTML_RENDER("html_render", "HTML 渲染阶段"),

  /**
   * 渲染结果截图采集阶段。
   */
  CAPTURE("capture", "截图采集阶段");

  /**
   * 与远端渲染脚本一致的阶段编码。
   */
  private final String code;

  /**
   * 渲染阶段的中文说明。
   */
  private final String desc;

  /**
   * 按远端报告的阶段编码查找受控枚举项，未识别编码将被忽略以防泄露不可信文本。
   *
   * @param code 阶段编码
   * @return 匹配的渲染阶段
   */
  public static Optional<RenderStage> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (RenderStage stage : values()) {
      if (stage.code.equals(code)) {
        return Optional.of(stage);
      }
    }
    return Optional.empty();
  }
}
