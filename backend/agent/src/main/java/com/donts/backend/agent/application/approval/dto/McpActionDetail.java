package com.donts.backend.agent.application.approval.dto;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 仅供用户审阅的结构化外部连接操作详情（用于 {@code mcp_action} 提案）。
 *
 * @param connectionName 目标 MCP 连接名称
 * @param tool 待批准的外部工具名称
 * @param risk 服务端识别的操作风险编码
 * @param arguments 待批准的完整外部调用参数（不含凭据与服务端操作键）
 */
public record McpActionDetail(
    String connectionName, String tool, String risk, Map<String, Object> arguments) {
  public McpActionDetail {
    arguments =
        arguments == null ? Map.of() : Collections.unmodifiableMap(new LinkedHashMap<>(arguments));
  }
}
