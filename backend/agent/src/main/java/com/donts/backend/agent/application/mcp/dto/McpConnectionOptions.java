package com.donts.backend.agent.application.mcp.dto;

/**
 * Available connection types and OAuth configuration.
 *
 * @param profile stable connection type
 * @param endpoint fixed endpoint, or null for custom
 * @param oauthAvailable whether a registered OAuth client is available
 * @param oauthUnavailableReason user-facing reason OAuth is unavailable
 */
public record McpConnectionOptions(
    String profile, String endpoint, boolean oauthAvailable, String oauthUnavailableReason) {}
