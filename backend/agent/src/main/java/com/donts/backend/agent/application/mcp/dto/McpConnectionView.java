package com.donts.backend.agent.application.mcp.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 不包含凭据的 MCP 连接公开状态。
 *
 * @param id                   MCP 连接稳定标识
 * @param name                 供用户识别的名称
 * @param profile              服务端配置的连接档案编码
 * @param endpoint             服务端配置档案中的公开目标地址，不包含凭据
 * @param credentialConfigured 是否已配置连接凭据，响应不返回凭据本身
 * @param tools                当前已探测且可展示的工具目录
 * @param testedAt             最近一次探测时刻，尚未探测时为 null
 * @param errorCode            最近探测失败的稳定错误码，无错误时为 null
 * @param revokedAt            撤销时刻，尚未撤销时为 null
 * @param authMode none, bearer or oauth
 * @param authorizationStatus authorization lifecycle status
 */
@JsonInclude(Include.ALWAYS)
@Builder
public record McpConnectionView(
    String id,
    String name,
    String profile,
    String endpoint,
    boolean credentialConfigured,
    List<McpToolView> tools,
    Instant testedAt,
    String errorCode,
    Instant revokedAt,
    String authMode,
    String authorizationStatus) {}
