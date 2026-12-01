package com.donts.backend.agent.application.mcp.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 仅供内部端口使用的连接资料，禁止作为 HTTP 响应。
 *
 * @param id          MCP 连接稳定标识
 * @param ownerId     可信执行身份所对应的账号标识
 * @param name        供用户识别的名称
 * @param profile     服务端配置的连接档案编码
 * @param credential  按账号和连接身份绑定加密的凭据密文，仅供内部适配器解密使用，禁止输出日志
 * @param catalog     已验证工具目录的内部 JSON 表示
 * @param revision    当前资源修订号
 * @param testedAt    最近一次探测时刻，尚未探测时为 null
 * @param errorCode   最近探测失败的稳定错误码，无错误时为 null
 * @param revokedAt   撤销时刻，尚未撤销时为 null
 * @param fingerprint 连接名称、档案和原始凭据组成的输入摘要，用于创建请求幂等比较
 * @param endpoint configured MCP resource endpoint
 * @param authMode none, bearer or oauth
 * @param credentialExpiresAt expiration of an OAuth access token, when supplied
 * @param refreshCredential encrypted OAuth refresh token
 * @param oauthIssuer exact issuer registered for this resource
 * @param oauthTokenEndpoint issuer-bound token endpoint discovered at authorization
 */
@Builder
public record McpConnectionData(
    String id,
    String ownerId,
    String name,
    String profile,
    String credential,
    String catalog,
    long revision,
    Instant testedAt,
    String errorCode,
    Instant revokedAt,
    String fingerprint,
    String endpoint,
    String authMode,
    Instant credentialExpiresAt,
    String refreshCredential,
    String oauthIssuer,
    String oauthTokenEndpoint) {
  @Override
  public String toString() {
    return "McpConnectionData[id=" + id + ", credential=<redacted>]";
  }

  /**
   * 构建中的敏感资料同样不得通过日志暴露。
   */
  public static class McpConnectionDataBuilder {
    @Override
    public String toString() {
      return "McpConnectionDataBuilder[credential=<redacted>]";
    }
  }
}
