package com.donts.backend.common.net;

import java.io.IOException;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.Socket;
import java.net.SocketAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.List;
import java.util.Objects;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.SchemePortResolver;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.TlsConfig;
import org.apache.hc.client5.http.impl.io.DefaultHttpClientConnectionOperator;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManager;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.client5.http.io.HttpClientConnectionOperator;
import org.apache.hc.client5.http.ssl.TlsSocketStrategy;
import org.apache.hc.core5.http.config.Lookup;
import org.apache.hc.core5.http.config.RegistryBuilder;
import org.apache.hc.core5.http.io.SocketConfig;
import org.apache.hc.core5.util.Timeout;

/**
 * 共享的 Apache HttpClient 5 DNS 钉住连接池构造器：强制禁用系统代理（Socket(Proxy.NO_PROXY)）并设置 TLS 握手超时。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class PinnedHttpConnections {
  /** 强制直连的代理选择器，防止请求经过系统 HTTP/HTTPS 代理绕过网络隔离。 */
  public static final ProxySelector NO_PROXY_SELECTOR =
      new ProxySelector() {
        @Override
        public List<Proxy> select(URI uri) {
          return List.of(Proxy.NO_PROXY);
        }

        @Override
        public void connectFailed(URI uri, SocketAddress sa, IOException ioe) {
          // 直连策略下不存在代理连接失败回调。
        }
      };

  /**
   * 构造仅连接已审批目标主机与 IP 的单连接池管理器，禁止任何代理、SOCKS 或跨主机 DNS 解析。
   *
   * @param targetHost 目标主机名或带括号的 IPv6 字面量
   * @param pinnedAddresses 已通过安全策略检验的解析 IP 地址数组
   * @param connectTimeout TCP 连接超时
   * @param socketTimeout 套接字读写超时
   * @param tlsHandshakeTimeout TLS 握手超时
   * @return 已配置安全运算符、DNS 钉住与超时预算的连接管理器
   */
  public static PoolingHttpClientConnectionManager buildConnectionManager(
      String targetHost,
      InetAddress[] pinnedAddresses,
      Timeout connectTimeout,
      Timeout socketTimeout,
      Timeout tlsHandshakeTimeout) {
    if (targetHost == null || targetHost.isBlank()) {
      throw new IllegalArgumentException("Target host must not be blank");
    }
    if (pinnedAddresses == null || pinnedAddresses.length == 0) {
      throw new IllegalArgumentException("Pinned addresses must not be empty");
    }
    Objects.requireNonNull(connectTimeout, "connectTimeout");
    Objects.requireNonNull(socketTimeout, "socketTimeout");
    Objects.requireNonNull(tlsHandshakeTimeout, "tlsHandshakeTimeout");

    // 1. 只允许解析预先校验并钉住的主机与地址列表，阻止连接阶段重绑定或重定向跳转解析其他主机。
    String expectedHost = OutboundTargetPolicy.stripIpBrackets(targetHost);
    InetAddress[] approved = pinnedAddresses.clone();
    DnsResolver pinnedDns =
        new DnsResolver() {
          @Override
          public InetAddress[] resolve(String requested) throws UnknownHostException {
            if (!OutboundTargetPolicy.stripIpBrackets(requested).equalsIgnoreCase(expectedHost)) {
              throw new UnknownHostException("Disallowed host lookup: " + requested);
            }
            return approved.clone();
          }

          @Override
          public String resolveCanonicalHostname(String requested) throws UnknownHostException {
            if (!OutboundTargetPolicy.stripIpBrackets(requested).equalsIgnoreCase(expectedHost)) {
              throw new UnknownHostException("Disallowed host lookup: " + requested);
            }
            return expectedHost;
          }
        };

    // 2. 强制覆盖连接运算符底层 Socket 工厂为 Proxy.NO_PROXY，彻底隔绝 JVM 系统代理与 SOCKS 配置。
    PoolingHttpClientConnectionManagerBuilder cmBuilder =
        new PoolingHttpClientConnectionManagerBuilder() {
          @Override
          protected HttpClientConnectionOperator createConnectionOperator(
              SchemePortResolver scheme, DnsResolver dns, TlsSocketStrategy tls) {
            Lookup<TlsSocketStrategy> tlsStrategies =
                RegistryBuilder.<TlsSocketStrategy>create().register("https", tls).build();
            return new DefaultHttpClientConnectionOperator(
                proxy -> new Socket(Proxy.NO_PROXY), scheme, dns, tlsStrategies);
          }
        };
    cmBuilder.setDnsResolver(pinnedDns);
    cmBuilder.setMaxConnTotal(1);
    cmBuilder.setMaxConnPerRoute(1);

    SocketConfig socketConfig =
        SocketConfig.custom().setSoTimeout(socketTimeout).setSocksProxyAddress(null).build();
    cmBuilder.setDefaultSocketConfig(socketConfig);

    ConnectionConfig connectionConfig =
        ConnectionConfig.custom()
            .setConnectTimeout(connectTimeout)
            .setSocketTimeout(socketTimeout)
            .build();
    cmBuilder.setDefaultConnectionConfig(connectionConfig);

    TlsConfig tlsConfig = TlsConfig.custom().setHandshakeTimeout(tlsHandshakeTimeout).build();
    cmBuilder.setDefaultTlsConfig(tlsConfig);
    return cmBuilder.build();
  }
}
