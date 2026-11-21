package com.donts.backend.agent.infrastructure.mcp.transport;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.Locale;
import java.util.Set;

public final class McpEndpointPolicy {
  /** 允许的出站代理基础端点最大字符数。 */
  private static final int MAX_ENDPOINT_LENGTH = 512;

  private McpEndpointPolicy() {}

  public static URI parse(String value, boolean allowLoopbackHttp) {
    try {
      // 先限制URL形态与协议，拒绝空白控制符、userinfo、查询参数、片段及未授权明文端点。
      if (value == null
          || value.isBlank()
          || value
              .codePoints()
              .anyMatch(cp -> Character.isWhitespace(cp) || Character.isISOControl(cp))) {
        throw new IllegalArgumentException();
      }
      URI uri = URI.create(value);
      if (uri.isOpaque()
          || uri.getHost() == null
          || uri.getHost().isBlank()
          || uri.getRawUserInfo() != null
          || uri.getRawQuery() != null
          || uri.getRawFragment() != null
          || uri.getPort() == 0
          || uri.getPort() > 65535) {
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

  /**
   * 规范化出站代理基础 URL：校验语法与本地/内网字面量，并剥离末尾斜杠。
   */
  public static String normalizeBaseEndpoint(String value, boolean allowLoopbackHttp) {
    if (value == null || value.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalized = value.strip();
    while (normalized.endsWith("/")) {
      normalized = normalized.substring(0, normalized.length() - 1);
    }
    if (normalized.length() > MAX_ENDPOINT_LENGTH) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    validateTargetWithoutDns(normalized, allowLoopbackHttp);
    return normalized;
  }

  /**
   * 仅做 URL 语法与内网/本地主机名及 IP 字面量校验，不触发 DNS 解析（用于出站代理模式）。
   */
  public static URI validateTargetWithoutDns(String value, boolean allowLoopbackHttp) {
    URI uri = parse(value, allowLoopbackHttp);
    String host = stripIpBrackets(uri.getHost()).toLowerCase(Locale.ROOT);
    if (host.isEmpty() || host.contains("%")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (loopback(uri, allowLoopbackHttp)) {
      return uri;
    }
    String trimmedHost = host.endsWith(".") ? host.substring(0, host.length() - 1) : host;
    if (trimmedHost.isEmpty() || isLocalOrInternalHost(trimmedHost)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    InetAddress literal = parseIpLiteralOrNull(trimmedHost);
    if (trimmedHost.contains(":") && literal == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (literal != null) {
      if (privateAddress(literal)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      return uri;
    }
    if (isObfuscatedNumericHost(trimmedHost)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return uri;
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

  private static String stripIpBrackets(String host) {
    if (host.startsWith("[") && host.endsWith("]") && host.length() > 2) {
      return host.substring(1, host.length() - 1);
    }
    return host;
  }

  private static boolean isLocalOrInternalHost(String host) {
    return "localhost".equals(host)
        || host.endsWith(".localhost")
        || host.endsWith(".local")
        || host.endsWith(".internal")
        || host.endsWith(".arpa")
        || host.endsWith(".invalid")
        || (!host.contains(".") && !host.contains(":"));
  }

  private static InetAddress parseIpLiteralOrNull(String host) {
    try {
      return InetAddress.ofLiteral(host);
    } catch (IllegalArgumentException ignored) {
      return null;
    }
  }

  private static boolean isObfuscatedNumericHost(String host) {
    int dot = host.lastIndexOf('.');
    String lastLabel = dot < 0 ? host : host.substring(dot + 1);
    return !lastLabel.isEmpty() && lastLabel.charAt(0) >= '0' && lastLabel.charAt(0) <= '9';
  }

  private static boolean privateAddress(InetAddress address) {
    if (address.isAnyLocalAddress()
        || address.isLoopbackAddress()
        || address.isLinkLocalAddress()
        || address.isSiteLocalAddress()
        || address.isMulticastAddress()) {
      return true;
    }
    byte[] bytes = address.getAddress();
    if (bytes.length == 4) {
      return isPrivateOrReservedIpv4(bytes);
    }
    if (bytes.length == 16) {
      return !isPublicIpv6(bytes);
    }
    return true;
  }

  private static boolean isPrivateOrReservedIpv4(byte[] bytes) {
    int first = bytes[0] & 0xff;
    int second = bytes[1] & 0xff;
    int third = bytes[2] & 0xff;
    return isLocalOrPrivateIpv4(first, second) || isSpecialOrDocIpv4(first, second, third);
  }

  private static boolean isLocalOrPrivateIpv4(int first, int second) {
    if (first == 0 || first == 10 || first == 127 || first >= 224) {
      return true;
    }
    return (first == 100 && second >= 64 && second <= 127)
        || (first == 169 && second == 254)
        || (first == 172 && second >= 16 && second <= 31)
        || (first == 192 && second == 168);
  }

  private static boolean isSpecialOrDocIpv4(int first, int second, int third) {
    if (first == 192 && second == 0 && (third == 0 || third == 2)) {
      return true;
    }
    if (first == 192 && second == 88 && third == 99) {
      return true;
    }
    return (first == 198 && (second == 18 || second == 19))
        || (first == 198 && second == 51 && third == 100)
        || (first == 203 && second == 0 && third == 113);
  }

  private static boolean isPublicIpv6(byte[] bytes) {
    int a = bytes[0] & 0xff;
    int b = bytes[1] & 0xff;
    int c = bytes[2] & 0xff;
    int d = bytes[3] & 0xff;
    // 仅允许 2000::/3 全球单播地址，并排除 6to4、Teredo/IETF 协议、文档前缀与旧实验段。
    if ((a & 0xe0) != 0x20) {
      return false;
    }
    if (a == 0x20 && b == 0x02) {
      return false;
    }
    if (a == 0x20 && b == 0x01 && c < 2) {
      return false;
    }
    if (a == 0x20 && b == 0x01 && c == 0x0d && d == 0xb8) {
      return false;
    }
    if (a == 0x3f && b == 0xfe) {
      return false;
    }
    return !(a == 0x3f && b == 0xff && (c & 0xf0) == 0);
  }
}
