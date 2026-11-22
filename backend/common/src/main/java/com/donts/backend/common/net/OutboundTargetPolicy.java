package com.donts.backend.common.net;

import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.Locale;
import java.util.Set;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 跨模块共享的 SSRF 目标 URL 与公网 IP 校验策略（纯 JDK，不依赖 Spring）。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class OutboundTargetPolicy {
  /** 出站代理基础端点的最大允许字符长度。 */
  public static final int MAX_BASE_ENDPOINT_LENGTH = 512;

  /** 公开网页抓取目标 URL 的最大允许字符长度。 */
  public static final int MAX_WEB_TARGET_LENGTH = 4096;

  /** 仅在显式允许测试回环 HTTP 时放行的本机主机名集合。 */
  private static final Set<String> LOOPBACK_HOSTS = Set.of("127.0.0.1", "localhost", "[::1]");

  /** 禁止访问的保留/内部域名后缀。 */
  private static final Set<String> BLOCKED_SUFFIXES =
      Set.of(".localhost", ".local", ".internal", ".arpa", ".invalid");

  /** 公开网页抓取策略：允许 http/https、仅标准端口、允许查询参数、剥离片段。 */
  private static final UriPolicy PUBLIC_WEB_POLICY =
      new UriPolicy(true, true, true, true, false, MAX_WEB_TARGET_LENGTH);

  /** 解析并校验公开网页 URL（不执行 DNS 解析，会检查字面 IP 与保留后缀并剥离片段）。 */
  public static URI parsePublicWebUri(String value) {
    URI uri = parseUri(value, PUBLIC_WEB_POLICY);
    validatePublicHostWithoutDns(uri.getHost());
    return uri;
  }

  /** 解析服务端点 URL（仅校验语法与协议；允许回环 HTTP 时放行本机回环明文端点）。 */
  public static URI parseEndpointUri(String value, boolean allowLoopbackHttp) {
    UriPolicy policy =
        new UriPolicy(false, false, false, false, allowLoopbackHttp, Integer.MAX_VALUE);
    return parseUri(value, policy);
  }

  /** 校验端点 URL 语法与非 DNS 主机规则（拒绝私网/保留 IP 字面量、内部后缀及混淆数字主机）。 */
  public static URI validateEndpointWithoutDns(String value, boolean allowLoopbackHttp) {
    URI uri = parseEndpointUri(value, allowLoopbackHttp);
    String stripped = stripIpBrackets(uri.getHost()).toLowerCase(Locale.ROOT);
    if (stripped.isEmpty() || stripped.contains("%")) {
      throw new IllegalArgumentException("Invalid endpoint host");
    }
    if (isLoopbackHttp(uri, allowLoopbackHttp)) {
      return uri;
    }
    validatePublicHostWithoutDns(uri.getHost());
    return uri;
  }

  /** 规范化出站代理基础 URL：校验语法与无 DNS 规则，并剥离末尾斜杠。 */
  public static String normalizeBaseEndpoint(String value, boolean allowLoopbackHttp) {
    if (value == null || value.isBlank()) {
      throw new IllegalArgumentException("Endpoint must not be blank");
    }
    String normalized = value.strip();
    while (normalized.endsWith("/")) {
      normalized = normalized.substring(0, normalized.length() - 1);
    }
    if (normalized.isEmpty() || normalized.length() > MAX_BASE_ENDPOINT_LENGTH) {
      throw new IllegalArgumentException("Endpoint length out of bounds");
    }
    validateEndpointWithoutDns(normalized, allowLoopbackHttp);
    return normalized;
  }

  /** 解析端点主机全部 DNS 地址并逐一核验均满足公网（或显式允许的本机回环）要求。 */
  public static InetAddress[] resolveEndpointAddresses(String value, boolean allowLoopbackHttp)
      throws UnknownHostException {
    URI uri = parseEndpointUri(value, allowLoopbackHttp);
    boolean expectLoopback = isLoopbackHttp(uri, allowLoopbackHttp);
    InetAddress[] addresses = InetAddress.getAllByName(uri.getHost());
    if (addresses.length == 0) {
      throw new UnknownHostException("Empty DNS result for host");
    }
    for (InetAddress address : addresses) {
      boolean allowed = expectLoopback ? address.isLoopbackAddress() : isPublicAddress(address);
      if (!allowed) {
        throw new IllegalArgumentException("Blocked target address");
      }
    }
    return addresses;
  }

  /** 返回规范化主机名（去除 IPv6 方括号与末尾根域点）。 */
  public static String normalizedHost(URI uri) {
    String host = stripIpBrackets(uri.getHost());
    return trimTrailingDot(host);
  }

  /** 去除 IPv6 字面量外层的方括号。 */
  public static String stripIpBrackets(String host) {
    if (host != null && host.startsWith("[") && host.endsWith("]") && host.length() > 2) {
      return host.substring(1, host.length() - 1);
    }
    return host;
  }

  /** 校验证实解析后的地址属于可路由的全球公网地址（拒绝私网、CGNAT、基准测试、文档、NAT64 等保留段）。 */
  public static boolean isPublicAddress(InetAddress address) {
    if (address == null
        || address.isAnyLocalAddress()
        || address.isLoopbackAddress()
        || address.isLinkLocalAddress()
        || address.isSiteLocalAddress()
        || address.isMulticastAddress()) {
      return false;
    }
    byte[] bytes = address.getAddress();
    if (bytes.length == 4) {
      return isPublicIpv4(bytes);
    }
    if (bytes.length == 16) {
      return isPublicIpv6(bytes);
    }
    return false;
  }

  /** 在不发起 DNS 解析的前提下校验主机名或 IP 字面量非保留/内网目标。 */
  public static void validatePublicHostWithoutDns(String rawHost) {
    if (rawHost == null) {
      throw new IllegalArgumentException("Missing host");
    }
    String lower = stripIpBrackets(rawHost).toLowerCase(Locale.ROOT);
    if (lower.isEmpty() || lower.contains("%")) {
      throw new IllegalArgumentException("Invalid host");
    }
    String trimmed = trimTrailingDot(lower);
    if (trimmed.isEmpty() || isBlockedHostName(trimmed)) {
      throw new IllegalArgumentException("Blocked host name");
    }
    if (trimmed.matches("[0-9.]+")) {
      requireCanonicalDottedIpv4(trimmed);
    }
    InetAddress literal = parseIpLiteralOrNull(trimmed);
    if (trimmed.contains(":") && literal == null) {
      throw new IllegalArgumentException("Malformed IPv6 literal");
    }
    if (literal != null) {
      if (!isPublicAddress(literal)) {
        throw new IllegalArgumentException("Blocked IP literal");
      }
      return;
    }
    if (isObfuscatedNumericHost(trimmed)) {
      throw new IllegalArgumentException("Blocked numeric host");
    }
  }

  private static void requireCanonicalDottedIpv4(String host) {
    // 拒绝 0177.0.0.1、127.1 等八进制/简写数字主机，避免 JDK ofLiteral 与系统解析器解释不一致。
    String[] parts = host.split("\\.", -1);
    if (parts.length != 4) {
      throw new IllegalArgumentException("Blocked non-canonical IPv4");
    }
    for (String part : parts) {
      if (part.isEmpty()
          || part.length() > 3
          || (part.length() > 1 && part.startsWith("0"))
          || Integer.parseInt(part) > 255) {
        throw new IllegalArgumentException("Blocked obfuscated IPv4");
      }
    }
  }

  private static URI parseUri(String value, UriPolicy policy) {
    // 1. 先检查长度、空白控制符及基本 URI 结构，拒绝 userinfo、非法端口及策略禁止的 query/fragment。
    URI uri = parseAuthorityUri(value, policy);

    // 2. 按策略校验协议与端口范围（公开网页限制标准端口，服务端点允许自定义端口与可选回环 HTTP）。
    validateSchemeAndPort(uri, policy);
    if (!policy.stripFragment()) {
      return uri;
    }
    String raw = uri.toString();
    int fragment = raw.indexOf('#');
    return fragment < 0 ? uri : URI.create(raw.substring(0, fragment));
  }

  private static URI parseAuthorityUri(String value, UriPolicy policy) {
    if (value == null
        || value.isBlank()
        || value.length() > policy.maxLength()
        || value
            .codePoints()
            .anyMatch(cp -> Character.isWhitespace(cp) || Character.isISOControl(cp))) {
      throw new IllegalArgumentException("Invalid URL characters or length");
    }
    URI uri = URI.create(value);
    if (uri.isOpaque()
        || uri.getHost() == null
        || uri.getHost().isBlank()
        || uri.getRawUserInfo() != null
        || uri.getPort() == 0
        || uri.getPort() > 65535) {
      throw new IllegalArgumentException("Invalid URI authority");
    }
    if (!policy.allowQuery() && uri.getRawQuery() != null) {
      throw new IllegalArgumentException("Query parameters are not allowed");
    }
    if (!policy.stripFragment() && uri.getRawFragment() != null) {
      throw new IllegalArgumentException("URL fragments are not allowed");
    }
    return uri;
  }

  private static void validateSchemeAndPort(URI uri, UriPolicy policy) {
    String scheme = uri.getScheme();
    boolean https = "https".equalsIgnoreCase(scheme);
    boolean http = "http".equalsIgnoreCase(scheme);
    if (!https
        && !(http && policy.allowHttp())
        && !isLoopbackHttp(uri, policy.allowLoopbackHttp())) {
      throw new IllegalArgumentException("Disallowed URI scheme");
    }
    if (policy.standardPortsOnly()) {
      int expectedPort = https ? 443 : 80;
      if (uri.getPort() != -1 && uri.getPort() != expectedPort) {
        throw new IllegalArgumentException("Non-standard port is not allowed");
      }
    }
  }

  private static boolean isLoopbackHttp(URI uri, boolean allowLoopbackHttp) {
    return allowLoopbackHttp
        && "http".equalsIgnoreCase(uri.getScheme())
        && LOOPBACK_HOSTS.contains(uri.getHost().toLowerCase(Locale.ROOT));
  }

  private static String trimTrailingDot(String host) {
    return host.endsWith(".") ? host.substring(0, host.length() - 1) : host;
  }

  private static boolean isBlockedHostName(String host) {
    if ("localhost".equals(host) || (!host.contains(".") && !host.contains(":"))) {
      return true;
    }
    for (String suffix : BLOCKED_SUFFIXES) {
      if (host.endsWith(suffix)) {
        return true;
      }
    }
    return false;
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

  private static boolean isPublicIpv4(byte[] bytes) {
    int first = Byte.toUnsignedInt(bytes[0]);
    int second = Byte.toUnsignedInt(bytes[1]);
    int third = Byte.toUnsignedInt(bytes[2]);
    if (first >= 224) {
      return false;
    }
    return switch (first) {
      case 0, 10, 127 -> false;
      case 100 -> second < 64 || second > 127;
      case 169 -> second != 254;
      case 172 -> second < 16 || second > 31;
      case 192 ->
          !(second == 168
              || (second == 0 && (third == 0 || third == 2))
              || (second == 88 && third == 99));
      case 198 -> !(second == 18 || second == 19 || (second == 51 && third == 100));
      case 203 -> !(second == 0 && third == 113);
      default -> true;
    };
  }

  private static boolean isPublicIpv6(byte[] bytes) {
    int a = Byte.toUnsignedInt(bytes[0]);
    int b = Byte.toUnsignedInt(bytes[1]);
    int c = Byte.toUnsignedInt(bytes[2]);
    int d = Byte.toUnsignedInt(bytes[3]);
    // 仅允许 2000::/3 全球单播段，排除 6to4、Teredo/IETF 协议、文档段(2001:db8::/32、3fff::/20)及 6bone(3ffe::/16)。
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

  /**
   * URL 语法校验策略选项。
   *
   * @param allowHttp 是否允许普通明文 http 协议
   * @param standardPortsOnly 是否仅允许协议默认端口（80/443）
   * @param allowQuery 是否允许携带查询字符串
   * @param stripFragment 是否剥离而非拒绝 URL fragment
   * @param allowLoopbackHttp 是否仅对本机回环地址放行 http 明文协议
   * @param maxLength 输入 URL 允许的最大字符数
   */
  private record UriPolicy(
      boolean allowHttp,
      boolean standardPortsOnly,
      boolean allowQuery,
      boolean stripFragment,
      boolean allowLoopbackHttp,
      int maxLength) {}
}
