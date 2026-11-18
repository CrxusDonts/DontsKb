package com.donts.backend.agent.application.capability.dto;

import com.donts.backend.agent.application.mcp.dto.McpScope;
import lombok.Builder;

/**
 * 准入已冻结的连接授权及其用途。
 *
 * @param connectionId 连接标识
 * @param connectionName 连接名称
 * @param toolName 工具名称
 * @param catalogHash 目录摘要
 * @param grantId 授权标识
 * @param resourceScope 授权类型
 */
@Builder
public record FrozenMcpScope(
    String connectionId,
    String connectionName,
    String toolName,
    String catalogHash,
    String grantId,
    String resourceScope) {
  /** 转换为可公开给引擎的只读范围对象。 */
  public McpScope scope() {
    return new McpScope(connectionId, connectionName, toolName, catalogHash, grantId);
  }
}
