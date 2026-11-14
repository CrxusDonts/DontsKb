package com.donts.backend.knowledge.api.draft;

import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 原生正文编辑能力目录的查询范围与节点能力族标识。
 */
@Getter
@RequiredArgsConstructor
public enum CapabilityFamily {
  /**
   * 仅返回能力概览摘要。
   */
  SUMMARY("summary", "能力摘要视图"),

  /**
   * 返回全部节点族与全部语义操作能力详情。
   */
  ALL("all", "全部能力详情"),

  /**
   * 文本、标题与基础行内能力族。
   */
  TEXT("text", "文本与基础块能力族"),

  /**
   * 无序、有序与任务列表能力族。
   */
  LIST("list", "列表能力族"),

  /**
   * 原生表格能力族。
   */
  TABLE("table", "表格能力族"),

  /**
   * 分栏、引用、提示块与折叠容器等布局能力族。
   */
  LAYOUT("layout", "布局与容器能力族"),

  /**
   * 图片、附件、HTML 嵌入与图表等媒体能力族。
   */
  MEDIA("media", "媒体与嵌入能力族");

  /**
   * 稳定协议编码。
   */
  private final String code;

  /**
   * 中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码查找能力族，未命中返回空值以便收集结构化诊断。
   *
   * @param code 能力族编码
   * @return 匹配的能力族枚举
   */
  public static Optional<CapabilityFamily> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (CapabilityFamily family : values()) {
      if (family.code.equals(code)) {
        return Optional.of(family);
      }
    }
    return Optional.empty();
  }

  /**
   * 判断该能力族是否代表具体的编辑器节点族，而非摘要或全量视图选项。
   *
   * @return 属于具体节点能力族时返回 true
   */
  public boolean isNodeFamily() {
    return this == TEXT || this == LIST || this == TABLE || this == LAYOUT || this == MEDIA;
  }
}
