package com.donts.backend.capture.domain.preview.model;

import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.Locale;
import java.util.Set;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * HTTP/HTTPS公共目标策略，不解析DNS也不允许调用方以单个好地址绕过混合解析。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class PublicWebTarget {
  /**
   * 不允许发起网络访问的本地或保留域名后缀。
   */
  private static final Set<String> BLOCKED_SUFFIXES =
      Set.of(".invalid", ".localhost", ".local", ".internal");

  public static URI parse(String value) {
    try {
      if (value == null
          || value.length() > 4096
          || value
              .codePoints()
              .anyMatch(point -> Character.isWhitespace(point) || Character.isISOControl(point))) {
        throw new PreviewFailure(PreviewError.BLOCKED_TARGET);
      }
      URI uri = URI.create(value);
      // 先验证协议、凭据和端口，再检查主机名与字面地址，整个阶段不解析DNS。
      requireNetworkEndpoint(uri);
      String host = host(uri).toLowerCase(Locale.ROOT);
      if (BLOCKED_SUFFIXES.stream().anyMatch(host::endsWith)
          || host.contains("%")
          || host.equals("localhost")
          || !host.contains(".") && !host.contains(":")) {
        throw new PreviewFailure(PreviewError.BLOCKED_TARGET);
      }
      requirePublicLiteral(host);
      String raw = uri.toString();
      int fragment = raw.indexOf('#');
      return fragment < 0 ? uri : URI.create(raw.substring(0, fragment));
    } catch (PreviewFailure failure) {
      throw failure;
    } catch (IllegalArgumentException | UnknownHostException _) {
      throw new PreviewFailure(PreviewError.BLOCKED_TARGET);
    }
  }

  private static void requireNetworkEndpoint(URI uri) {
    String scheme = uri.getScheme();
    if (scheme == null
        || !(scheme.equalsIgnoreCase("http") || scheme.equalsIgnoreCase("https"))
        || uri.getHost() == null
        || uri.getRawUserInfo() != null
        || uri.isOpaque()) {
      throw new PreviewFailure(PreviewError.BLOCKED_TARGET);
    }
    int port = uri.getPort();
    if (port != -1 && port != (scheme.equalsIgnoreCase("https") ? 443 : 80)) {
      throw new PreviewFailure(PreviewError.BLOCKED_TARGET);
    }
  }

  private static void requirePublicLiteral(String host) throws UnknownHostException {
    boolean ipv4 = host.matches("[0-9.]+");
    if (ipv4) {
      String[] parts = host.split("\\.", -1);
      if (parts.length != 4) {
        throw new PreviewFailure(PreviewError.BLOCKED_TARGET);
      }
      for (String part : parts) {
        if (part.isEmpty()
            || part.length() > 1 && part.startsWith("0")
            || Integer.parseInt(part) > 255) {
          throw new PreviewFailure(PreviewError.BLOCKED_TARGET);
        }
      }
    }
    // 只有已识别的IPv4/IPv6字面量进入JDK解析，不把域名在此阶段发送到DNS。
    if ((ipv4 || host.contains(":")) && !isPublic(InetAddress.getByName(host))) {
      throw new PreviewFailure(PreviewError.BLOCKED_TARGET);
    }
  }

  public static String host(URI uri) {
    String host = uri.getHost();
    if (host.startsWith("[") && host.endsWith("]")) {
      host = host.substring(1, host.length() - 1);
    }
    return host.endsWith(".") ? host.substring(0, host.length() - 1) : host;
  }

  public static boolean isPublic(InetAddress address) {
    if (address == null
        || address.isAnyLocalAddress()
        || address.isLoopbackAddress()
        || address.isLinkLocalAddress()
        || address.isSiteLocalAddress()
        || address.isMulticastAddress()) {
      return false;
    }
    byte[] bytes = address.getAddress();
    int a = Byte.toUnsignedInt(bytes[0]);
    int b = Byte.toUnsignedInt(bytes[1]);
    if (bytes.length == 4) {
      return isPublicIpv4(a, b, Byte.toUnsignedInt(bytes[2]));
    }
    if (bytes.length != 16 || (a & 0xe0) != 0x20) {
      return false;
    }
    int c = Byte.toUnsignedInt(bytes[2]);
    int d = Byte.toUnsignedInt(bytes[3]);
    return !(a == 0x20 && b == 0x02
        || a == 0x20 && b == 0x01 && (c < 2 || c == 0x0d && d == 0xb8)
        || a == 0x3f && b == 0xff && (c & 0xf0) == 0);
  }

  /**
   * 按IPv4首段列出保留网段，保持原有地址策略，不自行实现通用CIDR工具。
   */
  private static boolean isPublicIpv4(int a, int b, int c) {
    if (a >= 224) {
      return false;
    }
    return switch (a) {
      case 0, 10, 127 -> false;
      case 100 -> b < 64 || b > 127;
      case 169 -> b != 254;
      case 172 -> b < 16 || b > 31;
      case 192 -> !(b == 168 || b == 0 && (c == 0 || c == 2) || b == 88 && c == 99);
      case 198 -> !(b == 18 || b == 19 || b == 51 && c == 100);
      case 203 -> !(b == 0 && c == 113);
      default -> true;
    };
  }
}
