package com.donts.backend.agent.interfaces.http.approval.dto;

/**
 * 本人确认的连接及实际业务资源。
 *
 * @param operationId 同一授权操作重试复用的 UUID
 * @param digest 不可变提案摘要
 * @param connectionId 当前账号内明确确认的连接
 * @param resource 用户批准的仓库名称或 connection
 */
public record McpAccessAuthorizeRequest(
    String operationId, String digest, String connectionId, String resource) {}
