package com.donts.backend.agent.infrastructure.mcp;

/** The remote resource rejected authentication, independently of the local device session. */
public final class RemoteMcpAuthenticationException extends RuntimeException {
  public RemoteMcpAuthenticationException() {
    super("remote_mcp_authentication_failed");
  }
}
