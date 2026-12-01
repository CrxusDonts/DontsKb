package com.donts.backend.agent.domain.mcp.model;

import java.util.List;

/**
 * 对标准 MCP 响应的有界投影。
 *
 * @param text 文本块
 * @param resources 标准资源链接
 * @param structuredContent 结构化数据
 */
public record McpToolResult(
    List<String> text, List<ResourceLink> resources, Object structuredContent) {
  public McpToolResult {
    text = List.copyOf(text);
    resources = List.copyOf(resources);
  }

  /**
   * 标准 MCP 链接。
   *
   * @param uri 远端资源标识，不授予读取权限
   * @param name 资源名称
   * @param title 可选人类标题
   */
  public record ResourceLink(String uri, String name, String title) {}
}
