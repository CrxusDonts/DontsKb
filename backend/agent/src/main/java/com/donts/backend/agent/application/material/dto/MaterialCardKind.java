package com.donts.backend.agent.application.material.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;
import java.util.Arrays;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 后端归类的统一材料展示卡片类型。
 */
@Getter
@RequiredArgsConstructor
public enum MaterialCardKind {
  /** 知识库文档或文章块材料。 */
  DOCUMENT("document", "知识文档"),
  /** 收集箱卡片材料。 */
  CAPTURE("capture", "收集卡片"),
  /** 网络搜索与研究报告材料。 */
  WEB_SEARCH("web_search", "网络搜索"),
  /** 网页正文提取与站点爬取材料。 */
  WEB_PAGE("web_page", "网页正文"),
  /** 外部 MCP 连接只读服务数据。 */
  MCP("mcp", "服务数据"),
  /** 通用文本材料兜底类型。 */
  TEXT("text", "文本材料");

  /** 稳定协议编码。 */
  @JsonValue private final String code;

  /** 中文展示名称。 */
  private final String desc;

  @JsonCreator
  public static MaterialCardKind from(String code) {
    return Arrays.stream(values())
        .filter(value -> value.code.equals(code))
        .findFirst()
        .orElseThrow(() -> new IllegalArgumentException("Invalid material card kind: " + code));
  }
}
