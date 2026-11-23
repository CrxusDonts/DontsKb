package com.donts.backend.agent.infrastructure.sandbox.e2b;

import com.donts.backend.common.net.OutboundProxyConfig;
import com.donts.backend.common.net.OutboundTargetPolicy;
import java.io.IOException;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.List;
import okhttp3.Dns;
import okhttp3.Interceptor;
import okhttp3.Request;
import okhttp3.Response;

/**
 * 将经过 {@link E2bCreatePolicy} 校验后的 E2B 控制面与运行面 HTTPS 请求改写至 Cloudflare Worker {@code /proxy} 转发。
 */
public final class E2bProxyRelayInterceptor implements Interceptor {
  /** 允许经出站代理访问的 E2B 运行面子域后缀。 */
  private static final String E2B_SUBDOMAIN_SUFFIX = ".e2b.app";

  /** 用于校验字面量 IPv4 回环的测试主机名。 */
  private static final String LOOPBACK_IPV4 = "127.0.0.1";

  /** 用于校验字面量 IPv6 回环的测试主机名。 */
  private static final String LOOPBACK_IPV6 = "::1";

  /** 本次会话绑定的规范化出站代理配置。 */
  private final OutboundProxyConfig proxy;

  /**
   * 构造 E2B 出站代理转发拦截器。
   *
   * @param proxy 已规范化且包含访问密钥的出站代理配置
   */
  public E2bProxyRelayInterceptor(OutboundProxyConfig proxy) {
    if (proxy == null) {
      throw new IllegalArgumentException("OutboundProxyConfig must not be null");
    }
    this.proxy = proxy;
  }

  /**
   * 仅允许公网 IP 解析结果的 OkHttp {@link Dns}（可选放行本机回环 IP 字面量用于本地测试）。
   *
   * @param allowLoopbackLiterals 是否放行 {@code 127.0.0.1} / {@code ::1} IP 字面量
   * @return 校验公网可达性的 DNS 解析器
   */
  static Dns safeDns(boolean allowLoopbackLiterals) {
    return hostname -> {
      String stripped = OutboundTargetPolicy.stripIpBrackets(hostname);
      if (allowLoopbackLiterals
          && (LOOPBACK_IPV4.equals(stripped) || LOOPBACK_IPV6.equals(stripped))) {
        return List.of(InetAddress.ofLiteral(stripped));
      }
      InetAddress[] resolved = InetAddress.getAllByName(hostname);
      if (resolved.length == 0) {
        throw new UnknownHostException("Empty DNS result for host: " + hostname);
      }
      for (InetAddress address : resolved) {
        if (!OutboundTargetPolicy.isPublicAddress(address)) {
          throw new UnknownHostException("Blocked non-public address for host: " + hostname);
        }
      }
      return List.of(resolved);
    };
  }

  @Override
  public Response intercept(Chain chain) throws IOException {
    Request original = chain.request();
    String host = original.url().host();
    if (!original.url().isHttps()
        || !(E2bCreatePolicy.API_HOST.equals(host) || host.endsWith(E2B_SUBDOMAIN_SUFFIX))) {
      throw new IOException("Unexpected sandbox relay destination");
    }
    Request relayed =
        original
            .newBuilder()
            .url(proxy.proxyUri(original.url().toString()).toString())
            .header(OutboundProxyConfig.PROXY_AUTH_HEADER, proxy.bearerHeaderValue())
            .build();
    return chain.proceed(relayed);
  }
}
