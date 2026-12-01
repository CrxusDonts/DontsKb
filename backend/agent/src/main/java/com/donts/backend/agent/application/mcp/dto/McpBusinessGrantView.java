package com.donts.backend.agent.application.mcp.dto;

import java.time.Instant;

/**
 * 账号持久连接授权的公开显示信息。
 *
 * @param id 授权标识
 * @param connectionId 所属连接
 * @param resource 用户明确批准的业务范围
 * @param createdAt 创建时刻
 * @param revokedAt 撤销时刻，启用时为空
 */
public record McpBusinessGrantView(
    String id, String connectionId, String resource, Instant createdAt, Instant revokedAt) {}
