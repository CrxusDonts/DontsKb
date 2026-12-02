package com.donts.backend.agent.application.content.artifact.dto;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 模型可准备的作品类型，不包含任意脚本或二进制执行。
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
   * 只做结构校验的私有HTML作品（具备E2B能力时自动附加离线视觉截图）。
   */
  HTML("html", "HTML作品"),

  /**
   * 由沙箱生成的受控位图作品（PNG/JPEG/WEBP/GIF），入库后绑定为原生 assetImage 块。
   */
  IMAGE("image", "图片作品");

  /**
   * 全量受支持作品类型编码列表。
   */
  public static final List<String> CODES =
      Arrays.stream(values()).map(ArtifactKind::getCode).toList();

  /**
   * 稳定工具协议编码。
   */
  private final String code;

  /**
   * 作品含义。
   */
  private final String desc;

  public boolean exceedsTextSourceBudget(int bytes, int characters) {
    return switch (this) {
      case MERMAID -> bytes > 65536 || characters > 50000;
      case DRAWIO -> bytes > 2 * 1024 * 1024;
      case HTML -> bytes > 5 * 1024 * 1024;
      case IMAGE -> true;
    };
  }

  /**
   * 按稳定编码查找作品类型。
   *
   * @param code 作品类型编码
   * @return 匹配的作品类型
   */
  public static Optional<ArtifactKind> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (ArtifactKind kind : values()) {
      if (kind.code.equals(code)) {
        return Optional.of(kind);
      }
    }
    return Optional.empty();
  }
}
