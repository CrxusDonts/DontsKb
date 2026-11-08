package com.donts.backend.agent.application.mcp.dto;

import java.util.Map;

/**
 * MCP 工具的公开目录信息。
 *
 * @param name         供用户识别的名称
 * @param description  供用户和模型阅读的能力说明
 * @param risk         服务端识别的操作风险编码
 * @param readOnlyHint 工具目录声明的只读提示，仅作提示而非授权依据
 * @param inputSchema  工具参数的公开 JSON Schema
 */
public record McpToolView(
    String name,
    String description,
    String risk,
    boolean readOnlyHint,
    Map<String, Object> inputSchema) {}
