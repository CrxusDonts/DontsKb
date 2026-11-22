package com.donts.backend.capture.domain.snapshot.model;

import com.donts.backend.common.net.OutboundTargetPolicy;
import java.net.InetAddress;
import java.net.URI;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * HTTP/HTTPS 公共目标策略，不解析 DNS 也不允许调用方以单个好地址绕过混合解析。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class PublicWebTarget {
  /** 解析并校验公开网页抓取目标；违反安全策略时统一抛出 {@link SnapshotFailure}。 */
  public static URI parse(String value) {
    try {
      return OutboundTargetPolicy.parsePublicWebUri(value);
    } catch (IllegalArgumentException _) {
      throw new SnapshotFailure(SnapshotError.BLOCKED_TARGET);
    }
  }

  /** 返回规范化主机名（不含 IPv6 方括号及末尾点）。 */
  public static String host(URI uri) {
    return OutboundTargetPolicy.normalizedHost(uri);
  }

  /** 校验解析后的目标地址是否属于全球可路由公网 IP。 */
  public static boolean isPublic(InetAddress address) {
    return OutboundTargetPolicy.isPublicAddress(address);
  }
}
