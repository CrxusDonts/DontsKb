package com.donts.backend.agent.application.mcp.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import java.time.Instant;
import lombok.Builder;

/**
 * MCP 工具授权的公开状态。
 *
 * @param id            MCP 工具授权标识
 * @param connectionId  所属 MCP 连接标识
 * @param toolName      MCP 工具的稳定名称
 * @param resourceScope 授权允许的资源范围
 * @param createdAt     创建时刻，对外采用 ISO 8601 UTC 字符串
 * @param expiresAt     授权或提案失效时刻，对外采用 ISO 8601 UTC 字符串
 * @param revokedAt     撤销时刻，尚未撤销时为 null
 * @param currentDevice 此授权是否属于当前可信设备会话
 */
@JsonInclude(Include.ALWAYS)
@Builder
public record McpGrantView(
    String id,
    String connectionId,
    String toolName,
    String resourceScope,
    Instant createdAt,
    Instant expiresAt,
    Instant revokedAt,
    boolean currentDevice) {}
