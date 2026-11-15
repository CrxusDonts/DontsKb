package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 服务端预配置允许的 MCP 传输协议。
 */
@Getter
@RequiredArgsConstructor
public enum McpTransport {
  /**
   * Streamable HTTP 传输。
   */
  STREAMABLE_HTTP("streamable-http", "Streamable HTTP 传输"),
  /**
   * SSE 传输。
   */
  SSE("sse", "SSE 传输");

  /**
   * 部署配置使用的稳定编码。
   */
  private final String code;

  /**
   * 传输协议的中文说明。
   */
  private final String desc;

  /**
   * 将配置编码解析为受支持的 MCP 传输协议。
   *
   * @param code 传输协议编码
   * @return 对应的 MCP 传输协议
   */
  public static McpTransport fromCode(String code) {
    for (McpTransport transport : values()) {
      if (transport.code.equals(code)) {
        return transport;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
