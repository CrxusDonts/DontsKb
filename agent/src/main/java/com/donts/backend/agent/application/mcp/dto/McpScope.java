package com.donts.backend.agent.application.mcp.dto;

/**
 * 任务开始时冻结的 MCP 授权范围。
 *
 * @param connectionId   所属 MCP 连接标识
 * @param connectionName 冻结时的 MCP 连接名称
 * @param toolName       MCP 工具的稳定名称
 * @param catalogHash    已探测工具目录的固定摘要
 * @param grantId        冻结的具体授权标识，执行时仍需复核有效性
 */
public record McpScope(
    String connectionId,
    String connectionName,
    String toolName,
    String catalogHash,
    String grantId) {}
