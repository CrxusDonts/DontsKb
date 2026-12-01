package com.donts.backend.agent.infrastructure.mcp.oauth;

import java.net.URI;
import java.util.List;

/**
 * Validated authorization server metadata.
 *
 * @param issuer registered issuer
 * @param authorization browser authorization URL
 * @param token bounded confidential token endpoint
 * @param methods advertised token endpoint authentication methods
 */
record AuthorizationServer(String issuer, URI authorization, URI token, List<String> methods) {}
