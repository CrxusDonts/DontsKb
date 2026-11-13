package com.donts.backend.agent.application.content.artifact.dto;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 模型可准备的固定作品类型，不包含任意脚本或二进制执行。
 */
@Getter
@RequiredArgsConstructor
public enum ArtifactKind {
  /**
   * 原生Mermaid代码块。
   */
  MERMAID("mermaid", "Mermaid图形"),
  /**
   * 完整draw.io图源与PNG预览。
   */
  DRAWIO("drawio", "draw.io整图"),
  /**
   * 只做结构校验的私有HTML作品。
   */
  HTML("html", "HTML作品");

  /**
   * 稳定工具协议编码。
   */
  private final String code;

  /**
   * 作品含义。
   */
  private final String desc;
}
