package com.donts.backend.agent.infrastructure.persistence.mcp;

import java.time.Instant;
import lombok.Builder;

/**
 * 存储在 {@code agent_mcp_connections.oauth_state} 中的一次性 OAuth 挑战载荷。
 *
 * @param sessionDigest 发起授权的设备会话摘要
 * @param revision 绑定的连接版本号
 * @param issuer 选定的 OAuth issuer
 * @param tokenEndpoint 受信任的令牌端点
 * @param verifierCiphertext 加密后的 PKCE verifier
 * @param expiresAt 挑战过期时刻
 * @param consumedAt 一次性消费时刻，未消费时为空
 */
@Builder
public record McpOAuthStateValue(
    String sessionDigest,
    long revision,
    String issuer,
    String tokenEndpoint,
    String verifierCiphertext,
    Instant expiresAt,
    Instant consumedAt) {
  @Override
  public String toString() {
    return "McpOAuthStateValue[redacted]";
  }

  /** 避免诊断日志输出 OAuth 加密挑战载荷。 */
  public static class McpOAuthStateValueBuilder {
    @Override
    public String toString() {
      return "McpOAuthStateValueBuilder[redacted]";
    }
  }
}
