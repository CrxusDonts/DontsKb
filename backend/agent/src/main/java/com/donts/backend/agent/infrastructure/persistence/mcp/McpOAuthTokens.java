package com.donts.backend.agent.infrastructure.persistence.mcp;

import java.time.Instant;

/**
 * Encrypted tokens from a completed OAuth exchange.
 *
 * @param accessCiphertext account- and connection-bound encrypted access token
 * @param refreshCiphertext encrypted refresh token, if the server issued one
 * @param expiresAt access-token expiration
 */
public record McpOAuthTokens(String accessCiphertext, String refreshCiphertext, Instant expiresAt) {
  @Override
  public String toString() {
    return "McpOAuthTokens[redacted]";
  }
}
