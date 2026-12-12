package com.donts.backend.agent.application.mcp.dto;

import java.util.List;

/**
 * 当前任务可发现的单个连接及其已授权定义，不携带地址或凭据。
 *
 * @param id 连接标识
 * @param name 连接名称
 * @param profile 连接档案
 * @param ready 当前是否通过探测及凭据检查
 * @param tools 仍匹配冻结授权及当前目录摘要的工具
 */
public record McpToolCatalog(
    String id, String name, String profile, boolean ready, List<McpToolView> tools) {
  public McpToolCatalog {
    tools = List.copyOf(tools);
  }
}
