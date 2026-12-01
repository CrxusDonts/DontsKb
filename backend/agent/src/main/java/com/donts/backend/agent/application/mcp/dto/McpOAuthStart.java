package com.donts.backend.agent.application.mcp.dto;

import java.time.Instant;

/**
 * Authorization browser challenge; state is one-use and expires.
 *
 * @param authorizationUrl external authorization endpoint, including OAuth state and challenge
 * @param expiresAt expiration timestamp
 */
public record McpOAuthStart(String authorizationUrl, Instant expiresAt) {
  @Override
  public String toString() {
    return "McpOAuthStart[redacted]";
  }
}
