package com.donts.backend.agent.infrastructure.mcp.transport;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.net.OutboundTargetPolicy;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;

/**
 * Agent 出站连接（MCP、技能 URL、出站代理）的端点策略门面，委托共享 {@link OutboundTargetPolicy} 并映射为业务异常。
 */
public final class McpEndpointPolicy {
  private McpEndpointPolicy() {}

  public static URI parse(String value, boolean allowLoopbackHttp) {
    try {
      return OutboundTargetPolicy.parseEndpointUri(value, allowLoopbackHttp);
    } catch (IllegalArgumentException e) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /**
   * 规范化出站代理基础 URL：校验语法与本地/内网字面量，并剥离末尾斜杠。
   */
  public static String normalizeBaseEndpoint(String value, boolean allowLoopbackHttp) {
    try {
      return OutboundTargetPolicy.normalizeBaseEndpoint(value, allowLoopbackHttp);
    } catch (IllegalArgumentException e) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /**
   * 仅做 URL 语法与内网/本地主机名及 IP 字面量校验，不触发 DNS 解析（用于出站代理模式）。
   */
  public static URI validateTargetWithoutDns(String value, boolean allowLoopbackHttp) {
    try {
      return OutboundTargetPolicy.validateEndpointWithoutDns(value, allowLoopbackHttp);
    } catch (IllegalArgumentException e) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public static URI validate(String value, boolean local) {
    try {
      addresses(value, local);
      return parse(value, local);
    } catch (UnknownHostException e) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public static InetAddress[] addresses(String value, boolean local) throws UnknownHostException {
    try {
      return OutboundTargetPolicy.resolveEndpointAddresses(value, local);
    } catch (IllegalArgumentException e) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
