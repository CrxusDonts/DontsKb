package com.donts.backend.agent.infrastructure.mcp.transport;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.Set;

public final class McpEndpointPolicy {
  private McpEndpointPolicy() {}

  public static URI parse(String value, boolean allowLoopbackHttp) {
    try {
      // 先限制URL形态与协议，拒绝userinfo、查询参数、片段及未授权明文端点。
      URI uri = URI.create(value);
      if (uri.getHost() == null
          || uri.getRawUserInfo() != null
          || uri.getRawQuery() != null
          || uri.getRawFragment() != null
          || uri.getPort() > 65535
          || uri.getPath().isBlank()) {
        throw new IllegalArgumentException();
      }
      if (!"https".equals(uri.getScheme()) && !loopback(uri, allowLoopbackHttp)) {
        throw new IllegalArgumentException();
      }
      return uri;
    } catch (RuntimeException e) {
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
    // 每个解析地址都须通过同一策略；任一私网地址都会拒绝整个目标。
    URI uri = parse(value, local);
    InetAddress[] addresses = InetAddress.getAllByName(uri.getHost());
    for (InetAddress address : addresses) {
      if (loopback(uri, local) ? !address.isLoopbackAddress() : privateAddress(address)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return addresses;
  }

  private static boolean loopback(URI uri, boolean allowed) {
    return allowed
        && "http".equals(uri.getScheme())
        && Set.of("127.0.0.1", "localhost", "[::1]").contains(uri.getHost());
  }

  private static boolean privateAddress(InetAddress address) {
    if (address.isAnyLocalAddress()
        || address.isLoopbackAddress()
        || address.isLinkLocalAddress()
        || address.isSiteLocalAddress()
        || address.isMulticastAddress()) {
      return true;
    }
    byte[] b = address.getAddress();
    if (b.length == 16) {
      return (b[0] & 0xfe) == 0xfc;
    }
    int first = b[0] & 255, second = b[1] & 255;
    return first == 0
        || first >= 224
        || (first == 100 && second >= 64 && second <= 127)
        || (first == 192 && second == 0)
        || (first == 198 && (second == 18 || second == 19));
  }
}
