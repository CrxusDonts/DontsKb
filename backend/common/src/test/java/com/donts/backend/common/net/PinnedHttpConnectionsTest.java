package com.donts.backend.common.net;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.lang.reflect.Field;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.SocketAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.HttpRoute;
import org.apache.hc.client5.http.classic.methods.HttpGet;
import org.apache.hc.client5.http.config.TlsConfig;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.DefaultHttpClientConnectionOperator;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManager;
import org.apache.hc.client5.http.io.HttpClientConnectionOperator;
import org.apache.hc.core5.function.Resolver;
import org.apache.hc.core5.http.ClassicHttpResponse;
import org.apache.hc.core5.http.HttpHost;
import org.apache.hc.core5.http.io.SocketConfig;
import org.apache.hc.core5.util.Timeout;
import org.junit.jupiter.api.Test;

class PinnedHttpConnectionsTest {
  @Test
  void configuresDnsPinningNoProxyOperatorAndTlsHandshakeTimeout() throws Exception {
    InetAddress loopback = InetAddress.getByName("127.0.0.1");
    Timeout connectTimeout = Timeout.ofSeconds(3);
    Timeout socketTimeout = Timeout.ofSeconds(10);
    Timeout tlsTimeout = Timeout.ofSeconds(4);

    try (PoolingHttpClientConnectionManager manager =
        PinnedHttpConnections.buildConnectionManager(
            "api.example.test",
            new InetAddress[] {loopback},
            connectTimeout,
            socketTimeout,
            tlsTimeout)) {
      Field operatorField =
          PoolingHttpClientConnectionManager.class.getDeclaredField("connectionOperator");
      operatorField.setAccessible(true);
      HttpClientConnectionOperator operator =
          (HttpClientConnectionOperator) operatorField.get(manager);
      assertThat(operator).isInstanceOf(DefaultHttpClientConnectionOperator.class);

      Field dnsField = DefaultHttpClientConnectionOperator.class.getDeclaredField("dnsResolver");
      dnsField.setAccessible(true);
      DnsResolver dns = (DnsResolver) dnsField.get(operator);
      assertThat(dns.resolve("api.example.test")).containsExactly(loopback);
      assertThatThrownBy(() -> dns.resolve("evil.example.test"))
          .isInstanceOf(UnknownHostException.class);

      Field tlsField =
          PoolingHttpClientConnectionManager.class.getDeclaredField("tlsConfigResolver");
      tlsField.setAccessible(true);
      @SuppressWarnings("unchecked")
      Resolver<HttpHost, TlsConfig> tlsResolver =
          (Resolver<HttpHost, TlsConfig>) tlsField.get(manager);
      TlsConfig tlsConfig = tlsResolver.resolve(new HttpHost("https", "api.example.test", 443));
      assertThat(tlsConfig).isNotNull();
      assertThat(tlsConfig.getHandshakeTimeout()).isEqualTo(tlsTimeout);

      Field socketField =
          PoolingHttpClientConnectionManager.class.getDeclaredField("socketConfigResolver");
      socketField.setAccessible(true);
      @SuppressWarnings("unchecked")
      Resolver<HttpRoute, SocketConfig> socketResolver =
          (Resolver<HttpRoute, SocketConfig>) socketField.get(manager);
      SocketConfig socketConfig =
          socketResolver.resolve(new HttpRoute(new HttpHost("https", "api.example.test", 443)));
      assertThat(socketConfig.getSocksProxyAddress()).isNull();
    }
  }

  @Test
  void connectsUsingPinnedAddressEvenWhenJvmDefaultProxySelectorIsPoisoned() throws Exception {
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/ok",
        exchange -> {
          byte[] body = "ok".getBytes(StandardCharsets.UTF_8);
          exchange.sendResponseHeaders(200, body.length);
          exchange.getResponseBody().write(body);
          exchange.close();
        });
    server.start();
    ProxySelector previous = ProxySelector.getDefault();
    ProxySelector.setDefault(
        new ProxySelector() {
          @Override
          public List<Proxy> select(URI uri) {
            return List.of(
                new Proxy(Proxy.Type.HTTP, InetSocketAddress.createUnresolved("127.0.0.1", 1)));
          }

          @Override
          public void connectFailed(URI uri, SocketAddress sa, IOException ioe) {}
        });
    try (PoolingHttpClientConnectionManager manager =
            PinnedHttpConnections.buildConnectionManager(
                "pinned.invalid",
                new InetAddress[] {InetAddress.getByName("127.0.0.1")},
                Timeout.ofSeconds(2),
                Timeout.ofSeconds(2),
                Timeout.ofSeconds(2));
        CloseableHttpClient client =
            HttpClients.custom()
                .setConnectionManager(manager)
                .setProxySelector(PinnedHttpConnections.NO_PROXY_SELECTOR)
                .build()) {
      HttpGet get = new HttpGet("http://pinned.invalid:" + server.getAddress().getPort() + "/ok");
      String body =
          client.execute(
              get,
              (ClassicHttpResponse response) ->
                  new String(
                      response.getEntity().getContent().readAllBytes(), StandardCharsets.UTF_8));
      assertThat(body).isEqualTo("ok");
    } finally {
      ProxySelector.setDefault(previous);
      server.stop(0);
    }
  }
}
