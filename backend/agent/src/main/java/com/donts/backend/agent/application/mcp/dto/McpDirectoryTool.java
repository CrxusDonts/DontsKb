package com.donts.backend.agent.application.mcp.dto;

import java.util.Map;

/**
 * 可供模型发现的 MCP 工具目录项。
 *
 * @param connectionId   所属 MCP 连接标识
 * @param connectionName 冻结时的 MCP 连接名称
 * @param toolName       MCP 工具的稳定名称
 * @param description    供用户和模型阅读的能力说明
 * @param inputSchema    工具参数的公开 JSON Schema
 */
public record McpDirectoryTool(
    String connectionId,
    String connectionName,
    String toolName,
    String description,
    Map<String, Object> inputSchema) {}
