package com.donts.backend.agent.infrastructure.persistence.mcp;

import java.time.Instant;
import lombok.Builder;

/**
 * A one-use OAuth challenge bound to the initiating account and connection revision.
 *
 * @param stateHash digest of public browser state
 * @param ownerId trusted account
 * @param connectionId existing connection
 * @param sessionDigest device session to recheck on callback
 * @param revision connection revision
 * @param issuer selected registered OAuth issuer
 * @param tokenEndpoint trusted token endpoint
 * @param verifierCiphertext encrypted PKCE verifier
 * @param expiresAt challenge expiration
 */
@Builder
public record McpOAuthPending(
    String stateHash,
    String ownerId,
    String connectionId,
    String sessionDigest,
    long revision,
    String issuer,
    String tokenEndpoint,
    String verifierCiphertext,
    Instant expiresAt) {
  @Override
  public String toString() {
    return "McpOAuthPending[redacted]";
  }

  /** Prevent diagnostics from exposing OAuth attempt data. */
  public static class McpOAuthPendingBuilder {
    @Override
    public String toString() {
      return "McpOAuthPendingBuilder[redacted]";
    }
  }
}
