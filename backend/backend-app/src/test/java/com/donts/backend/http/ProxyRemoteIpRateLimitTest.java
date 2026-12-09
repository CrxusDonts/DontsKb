package com.donts.backend.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.identity.api.IdentityApi;
import com.donts.backend.identity.api.IdentityApi.LoginResult;
import com.donts.backend.identity.api.IdentityApi.UserView;
import com.donts.backend.identity.application.device.DeviceAuthorizationService;
import com.donts.backend.identity.application.device.dto.DeviceGrant;
import com.donts.backend.identity.application.device.dto.DevicePollResult;
import com.donts.backend.identity.infrastructure.redis.RedissonIdentityThrottle;
import com.donts.backend.identity.interfaces.http.AuthController;
import com.donts.backend.identity.interfaces.http.device.DeviceAuthorizationController;
import com.donts.backend.identity.interfaces.http.device.dto.DeviceAuthorizationRequest;
import com.donts.backend.identity.interfaces.http.device.dto.DeviceTokenRequest;
import com.donts.backend.identity.interfaces.http.dto.LoginRequest;
import jakarta.servlet.ServletException;
import java.io.IOException;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import org.apache.catalina.connector.Connector;
import org.apache.catalina.connector.Request;
import org.apache.catalina.connector.Response;
import org.apache.catalina.valves.RemoteIpValve;
import org.apache.catalina.valves.ValveBase;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.redisson.api.RRateLimiter;
import org.redisson.api.RedissonClient;
import org.springframework.boot.autoconfigure.web.WebProperties;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.boot.tomcat.autoconfigure.TomcatServerProperties;
import org.springframework.boot.tomcat.autoconfigure.TomcatWebServerFactoryCustomizer;
import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.autoconfigure.ServerProperties;
import org.springframework.core.env.PropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.web.MockHttpServletResponse;

class ProxyRemoteIpRateLimitTest {
  @Test
  void applicationYamlConfiguresNativeRemoteIpValveAndDistinguishesClientIpsForAuthRateLimits()
      throws Exception {
    RemoteIpValve valve = loadConfiguredRemoteIpValve();
    assertThat(valve.getRemoteIpHeader()).isEqualTo("X-Forwarded-For");
    assertThat(valve.getProtocolHeader()).isEqualTo("X-Forwarded-Proto");
    assertThat(valve.getInternalProxies())
        .contains("127.0.0.0/8", "::1/128", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16");

    IdentityApi identity = mock(IdentityApi.class);
    LoginResult loginResult =
        LoginResult.bearer(
            "token", Instant.parse("2026-12-31T00:00:00Z"), new UserView("u1", "alice"));
    when(identity.login(eq("alice"), eq("secret"), anyString())).thenReturn(loginResult);

    DeviceAuthorizationService devices = mock(DeviceAuthorizationService.class);
    DeviceGrant grant =
        DeviceGrant.builder()
            .deviceCode("dev-code")
            .userCode("USER-1234")
            .verificationUri("https://app.example/device")
            .verificationUriComplete("https://app.example/device?code=USER-1234")
            .expiresIn(600)
            .interval(5)
            .build();
    when(devices.authorize(eq("CLI"), anyString())).thenReturn(grant);
    when(devices.poll(eq("dev-code"), anyString()))
        .thenReturn(new DevicePollResult(loginResult, null));

    AuthController authController = new AuthController(identity);
    DeviceAuthorizationController deviceController =
        new DeviceAuthorizationController(devices, mock(CurrentActor.class));

    // 1. 可信回环代理（127.0.0.1）携带不同 X-Forwarded-For 客户端 IP，限流键不再折叠为 127.0.0.1
    String firstClientIp =
        dispatchThroughValve(
            valve,
            "127.0.0.1",
            "203.0.113.10",
            req -> {
              authController.login(
                  new LoginRequest("alice", "secret"), req, new MockHttpServletResponse());
              deviceController.authorize(new DeviceAuthorizationRequest("CLI"), req);
              deviceController.token(
                  new DeviceTokenRequest("dev-code"), req, new MockHttpServletResponse());
            });
    String secondClientIp =
        dispatchThroughValve(
            valve,
            "127.0.0.1",
            "203.0.113.20",
            req -> {
              authController.login(
                  new LoginRequest("alice", "secret"), req, new MockHttpServletResponse());
              deviceController.authorize(new DeviceAuthorizationRequest("CLI"), req);
              deviceController.token(
                  new DeviceTokenRequest("dev-code"), req, new MockHttpServletResponse());
            });
    assertThat(firstClientIp).isEqualTo("203.0.113.10");
    assertThat(secondClientIp).isEqualTo("203.0.113.20");

    // 2. 客户端左端伪造 X-Forwarded-For，经可信反代追加真实客户端 IP 后，从右向左取首个非内部代理 IP
    String spoofedLeftResolved =
        dispatchThroughValve(valve, "127.0.0.1", "1.2.3.4, 203.0.113.30", req -> {});
    assertThat(spoofedLeftResolved).isEqualTo("203.0.113.30");

    // 3. 公网直连伪造 X-Forwarded-For 不在 internal-proxies 白名单中，必须忽略并保留真实对端 IP
    String untrustedResolved =
        dispatchThroughValve(valve, "198.51.100.9", "203.0.113.99", req -> {});
    assertThat(untrustedResolved).isEqualTo("198.51.100.9");

    // 4. 校验控制器传给认证与设备授权服务的真实客户端 IP 精确区分不同来源
    ArgumentCaptor<String> loginIps = ArgumentCaptor.forClass(String.class);
    verify(identity, org.mockito.Mockito.times(2))
        .login(eq("alice"), eq("secret"), loginIps.capture());
    assertThat(loginIps.getAllValues()).containsExactly("203.0.113.10", "203.0.113.20");

    ArgumentCaptor<String> deviceAuthIps = ArgumentCaptor.forClass(String.class);
    verify(devices, org.mockito.Mockito.times(2)).authorize(eq("CLI"), deviceAuthIps.capture());
    assertThat(deviceAuthIps.getAllValues()).containsExactly("203.0.113.10", "203.0.113.20");

    ArgumentCaptor<String> devicePollIps = ArgumentCaptor.forClass(String.class);
    verify(devices, org.mockito.Mockito.times(2)).poll(eq("dev-code"), devicePollIps.capture());
    assertThat(devicePollIps.getAllValues()).containsExactly("203.0.113.10", "203.0.113.20");

    // 5. 校验 RedissonIdentityThrottle 为不同客户端 IP 生成不同地址限流键
    RedissonClient redisson = mock(RedissonClient.class);
    RRateLimiter limiter = mock(RRateLimiter.class);
    when(redisson.getRateLimiter(anyString())).thenReturn(limiter);
    when(limiter.tryAcquire()).thenReturn(true);
    RedissonIdentityThrottle throttle = new RedissonIdentityThrottle(redisson);
    throttle.check("alice", firstClientIp);
    throttle.check("alice", secondClientIp);

    ArgumentCaptor<String> rateKeys = ArgumentCaptor.forClass(String.class);
    verify(redisson, org.mockito.Mockito.atLeast(2)).getRateLimiter(rateKeys.capture());
    List<String> addressKeys =
        rateKeys.getAllValues().stream()
            .filter(key -> key.startsWith("donts:login:rate:address:"))
            .toList();
    assertThat(addressKeys).hasSize(2);
    assertThat(addressKeys.get(0)).isNotEqualTo(addressKeys.get(1));
  }

  private static RemoteIpValve loadConfiguredRemoteIpValve() throws IOException {
    YamlPropertySourceLoader loader = new YamlPropertySourceLoader();
    List<PropertySource<?>> sources =
        loader.load("application", new ClassPathResource("application.yaml"));
    StandardEnvironment environment = new StandardEnvironment();
    for (PropertySource<?> source : sources) {
      environment.getPropertySources().addLast(source);
    }
    Binder binder = Binder.get(environment);
    ServerProperties serverProperties = binder.bind("server", ServerProperties.class).get();
    TomcatServerProperties tomcatProperties =
        binder.bind("server.tomcat", TomcatServerProperties.class).get();
    assertThat(serverProperties.getForwardHeadersStrategy())
        .isEqualTo(ServerProperties.ForwardHeadersStrategy.NATIVE);

    TomcatServletWebServerFactory factory = new TomcatServletWebServerFactory();
    TomcatWebServerFactoryCustomizer customizer =
        new TomcatWebServerFactoryCustomizer(
            environment, serverProperties, tomcatProperties, new WebProperties());
    customizer.customize(factory);

    return factory.getEngineValves().stream()
        .filter(RemoteIpValve.class::isInstance)
        .map(RemoteIpValve.class::cast)
        .findFirst()
        .orElseThrow(() -> new AssertionError("RemoteIpValve was not configured"));
  }

  private static String dispatchThroughValve(
      RemoteIpValve valve,
      String peerRemoteAddr,
      String xForwardedFor,
      java.util.function.Consumer<Request> handler)
      throws IOException, ServletException {
    AtomicReference<String> observedRemoteAddr = new AtomicReference<>();
    valve.setNext(
        new ValveBase() {
          @Override
          public void invoke(Request request, Response response) {
            observedRemoteAddr.set(request.getRemoteAddr());
            handler.accept(request);
          }
        });
    Connector connector = new Connector();
    org.apache.coyote.Request coyoteRequest = new org.apache.coyote.Request();
    coyoteRequest.remoteAddr().setString(peerRemoteAddr);
    coyoteRequest.remoteHost().setString(peerRemoteAddr);
    coyoteRequest.getMimeHeaders().addValue("X-Forwarded-For").setString(xForwardedFor);
    coyoteRequest.getMimeHeaders().addValue("X-Forwarded-Proto").setString("https");

    Request catalinaRequest = new Request(connector, coyoteRequest);
    Response catalinaResponse = new Response(new org.apache.coyote.Response());
    valve.invoke(catalinaRequest, catalinaResponse);
    return observedRemoteAddr.get();
  }
}
