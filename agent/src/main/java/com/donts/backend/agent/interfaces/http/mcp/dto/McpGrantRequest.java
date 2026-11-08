package com.donts.backend.agent.interfaces.http.mcp.dto;

/**
 * 为当前会话授予指定工具的有时限使用权限。
 *
 * @param operationId 本次授权的 UUID 幂等标识
 * @param tool        服务端工具目录中的精确名称
 * @param seconds     授权有效期，单位秒，允许 60–3600 秒
 */
public record McpGrantRequest(String operationId, String tool, int seconds) {}
