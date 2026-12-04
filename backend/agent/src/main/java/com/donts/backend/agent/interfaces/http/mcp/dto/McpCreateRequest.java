package com.donts.backend.agent.interfaces.http.mcp.dto;

import lombok.Builder;

/**
 * 基于部署端允许的连接配置建立个人 MCP 连接。
 *
 * @param operationId 创建连接的 UUID 幂等标识
 * @param name        用户可辨认的连接名称
 * @param profile     部署端预设连接配置的稳定标识，不能传任意 URL
 * @param endpoint custom HTTPS streamable HTTP endpoint
 * @param authMode authentication mode
 * @param credential  可空的连接凭据；仅用于加密保存，不进入诊断字符串
 */
@Builder
public record McpCreateRequest(
    String operationId,
    String name,
    String profile,
    String credential,
    String endpoint,
    String authMode) {
  @Override
  public String toString() {
    return "McpCreateRequest[operationId="
        + operationId
        + ", name="
        + name
        + ", profile="
        + profile
        + ", credential=<redacted>]";
  }

  /** 构建中的连接凭据同样不得通过日志暴露。 */
  public static class McpCreateRequestBuilder {
    @Override
    public String toString() {
      return "McpCreateRequest.McpCreateRequestBuilder[operationId="
          + operationId
          + ", name="
          + name
          + ", profile="
          + profile
          + ", credential=<redacted>]";
    }
  }
}
