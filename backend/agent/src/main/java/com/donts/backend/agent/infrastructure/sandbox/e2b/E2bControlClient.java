package com.donts.backend.agent.infrastructure.sandbox.e2b;

import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxControl;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.infrastructure.serviceconfig.ToolServiceOutboundProxyResolver;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.donts.backend.common.net.OutboundProxyResolver;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.io.InterruptedIOException;
import java.net.Proxy;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import okhttp3.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * 固定E2B控制面：严格核对原operation标签，DELETE后必须GET 404。
 */
@Component
public class E2bControlClient implements SandboxControl {
  /**
   * 固定目的主机。
   */
  private static final String ROOT = "https://api.e2b.app";

  /**
   * 控制面认证头。
   */
  private static final String KEY = "X-API-Key";

  /** 单个远端实例的控制路径前缀。 */
  private static final String SANDBOX_PATH = "/sandboxes/";

  /** 幂等 GET 最多尝试次数（首试 + 1 次退避重试）。 */
  private static final int IDEMPOTENT_GET_MAX_ATTEMPTS = 2;

  /** 幂等 GET 瞬时失败后的退避毫秒数。 */
  private static final long IDEMPOTENT_GET_RETRY_DELAY_MS = 300L;

  /**
   * 原账号供应商版本，运行调用与远端清理分别授权。
   */
  private final ToolServiceConnections connections;

  /**
   * 无代理、无跳转、无自动重试。
   */
  private final OkHttpClient http;

  /**
   * 可选按账号解析 Cloudflare 出站代理配置。
   */
  private final OutboundProxyResolver proxyResolver;

  public E2bControlClient(ToolServiceConnections connections) {
    this(
        connections,
        createDefaultHttpClient(),
        owner -> ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
  }

  @Autowired
  public E2bControlClient(ToolServiceConnections connections, OutboundProxyResolver proxyResolver) {
    this(connections, createDefaultHttpClient(), proxyResolver);
  }

  public E2bControlClient(ToolServiceConnections connections, OkHttpClient http) {
    this(
        connections,
        http,
        owner -> ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
  }

  public E2bControlClient(
      ToolServiceConnections connections, OkHttpClient http, OutboundProxyResolver proxyResolver) {
    this.connections = connections;
    this.http = http;
    this.proxyResolver = proxyResolver;
  }

  private static OkHttpClient createDefaultHttpClient() {
    return new OkHttpClient.Builder()
        .proxy(Proxy.NO_PROXY)
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .dns(E2bProxyRelayInterceptor.safeDns(true))
        .pingInterval(Duration.ofSeconds(15))
        .connectTimeout(Duration.ofSeconds(15))
        .readTimeout(Duration.ofSeconds(15))
        .callTimeout(Duration.ofSeconds(20))
        .build();
  }

  /**
   * 短程序和持久任务共用原操作核实，不创建替代实例。
   */
  public void cleanup(String owner, String credentialVersion, String operation, String knownId) {
    boolean interrupted = Thread.interrupted();
    try {
      if (valid(knownId)) {
        kill(owner, credentialVersion, knownId);
        return;
      }
      List<RemoteSandboxRef> owned = findCreation(owner, credentialVersion, operation);
      for (RemoteSandboxRef remote : owned) {
        kill(owner, credentialVersion, remote.id());
      }
      if (!findCreation(owner, credentialVersion, operation).isEmpty()) {
        throw new SandboxFailure(SandboxFailureCode.SANDBOX_CLEANUP_PENDING);
      }
    } finally {
      if (interrupted) {
        Thread.currentThread().interrupt();
      }
    }
  }

  @Override
  public List<RemoteSandboxRef> findCreation(
      String owner, String credentialVersion, String operation) {
    if (operation == null || !operation.matches("[a-zA-Z0-9_-]{1,100}")) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_OPERATION_INVALID);
    }
    HttpUrl root = Objects.requireNonNull(HttpUrl.parse(ROOT + "/v2/sandboxes"));
    HttpUrl url =
        root.newBuilder()
            .addQueryParameter("metadata", "dontskb_operation=" + operation)
            .addQueryParameter("limit", "100")
            .build();
    Request request =
        applyProxy(
            owner,
            new Request.Builder()
                .url(url)
                .header(
                    KEY,
                    connections
                        .forCleanup(owner, ToolServiceProvider.E2B, credentialVersion)
                        .apiKey())
                .build());
    try (Response response = executeIdempotentGet(request)) {
      if (!response.isSuccessful() || response.body() == null) {
        throw new SandboxFailure(SandboxFailureCode.SANDBOX_VERIFICATION_UNAVAILABLE);
      }
      byte[] bytes = response.body().byteStream().readNBytes(1048577);
      if (bytes.length > 1048576) {
        throw new SandboxFailure(SandboxFailureCode.SANDBOX_VERIFICATION_LIMIT);
      }
      List<?> values = JsonUtils.fromJson(new String(bytes, StandardCharsets.UTF_8), List.class);
      List<RemoteSandboxRef> result = new ArrayList<>();
      for (Object item : values) {
        if (item instanceof Map<?, ?> value
            && value.get("metadata") instanceof Map<?, ?> metadata
            && operation.equals(metadata.get("dontskb_operation"))
            && "agent-code-v1".equals(metadata.get("dontskb_role"))
            && value.get("sandboxID") instanceof String id
            && valid(id)) {
          result.add(new RemoteSandboxRef(id, operation, SandboxRunStatus.RUNNING.getCode()));
        }
      }
      return List.copyOf(result);
    } catch (IOException failure) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_VERIFICATION_UNAVAILABLE);
    }
  }

  @Override
  public void kill(String owner, String credentialVersion, String remote) {
    if (!valid(remote)) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_ID_INVALID);
    }
    boolean interrupted = Thread.interrupted();
    try {
      Request remove =
          applyProxy(
              owner,
              new Request.Builder()
                  .url(ROOT + SANDBOX_PATH + remote)
                  .header(
                      KEY,
                      connections
                          .forCleanup(owner, ToolServiceProvider.E2B, credentialVersion)
                          .apiKey())
                  .delete()
                  .build());
      try (Response response = http.newCall(remove).execute()) {
        if (!response.isSuccessful() && response.code() != 404) {
          throw new SandboxFailure(SandboxFailureCode.SANDBOX_CLEANUP_PENDING);
        }
      } catch (IOException | RuntimeException lostDelete) {
        /* 原ID的GET核实可解决DELETE响应丢失，绝不删除另一个实例。 */
      }
      Request verify =
          applyProxy(
              owner,
              new Request.Builder()
                  .url(ROOT + SANDBOX_PATH + remote)
                  .header(
                      KEY,
                      connections
                          .forCleanup(owner, ToolServiceProvider.E2B, credentialVersion)
                          .apiKey())
                  .build());
      try (Response response = executeIdempotentGet(verify)) {
        if (response.code() != 404) {
          throw new SandboxFailure(SandboxFailureCode.SANDBOX_CLEANUP_PENDING);
        }
      }
    } catch (IOException failure) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_CLEANUP_PENDING);
    } finally {
      if (interrupted) {
        Thread.currentThread().interrupt();
      }
    }
  }

  /** 调整现有实例的期限，并以该实例的 GET endAt 确认实际生效。 */
  @Override
  public java.time.Instant renew(
      String owner, String credentialVersion, String remote, int timeoutSeconds) {
    connections.pinned(owner, ToolServiceProvider.E2B, credentialVersion);
    if (!valid(remote) || timeoutSeconds < 1 || timeoutSeconds > 600) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_OPERATION_INVALID);
    }
    java.time.Instant threshold =
        java.time.Instant.now().plusSeconds(timeoutSeconds - Math.min(30, timeoutSeconds / 10));
    RequestBody body =
        RequestBody.create(
            JsonUtils.toJson(Map.of("timeout", timeoutSeconds)), MediaType.get("application/json"));
    Request update =
        applyProxy(
            owner,
            new Request.Builder()
                .url(ROOT + SANDBOX_PATH + remote + "/timeout")
                .header(
                    KEY,
                    connections.pinned(owner, ToolServiceProvider.E2B, credentialVersion).apiKey())
                .post(body)
                .build());
    try (Response ignored = http.newCall(update).execute()) {
      // 响应未知或错误均只核验原实例，不重建。
    } catch (IOException | RuntimeException unknown) {
      // GET 继续核对已知实例。
    }
    java.time.Instant end = inspect(owner, credentialVersion, remote);
    if (end.isBefore(threshold)) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_VERIFICATION_UNAVAILABLE);
    }
    return end;
  }

  /** 核验连接后的同一运行实例及其实际 endAt。 */
  public java.time.Instant inspect(String owner, String credentialVersion, String remote) {
    connections.pinned(owner, ToolServiceProvider.E2B, credentialVersion);
    if (!valid(remote)) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_ID_INVALID);
    }
    Request verify =
        applyProxy(
            owner,
            new Request.Builder()
                .url(ROOT + SANDBOX_PATH + remote)
                .header(
                    KEY,
                    connections.pinned(owner, ToolServiceProvider.E2B, credentialVersion).apiKey())
                .build());
    try (Response response = executeIdempotentGet(verify)) {
      if (!response.isSuccessful() || response.body() == null) {
        throw new SandboxFailure(SandboxFailureCode.SANDBOX_VERIFICATION_UNAVAILABLE);
      }
      byte[] bytes = response.body().byteStream().readNBytes(65537);
      if (bytes.length > 65536) {
        throw new SandboxFailure(SandboxFailureCode.SANDBOX_VERIFICATION_LIMIT);
      }
      Map<?, ?> data = JsonUtils.fromJson(new String(bytes, StandardCharsets.UTF_8), Map.class);
      if (!remote.equals(data.get("sandboxID"))
          || !"running".equals(data.get("state"))
          || !(data.get("endAt") instanceof String text)) {
        throw new SandboxFailure(SandboxFailureCode.SANDBOX_VERIFICATION_UNAVAILABLE);
      }
      java.time.Instant end = java.time.Instant.parse(text);
      if (!end.isAfter(java.time.Instant.now())) {
        throw new SandboxFailure(SandboxFailureCode.SANDBOX_VERIFICATION_UNAVAILABLE);
      }
      return end;
    } catch (IOException | java.time.DateTimeException error) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_VERIFICATION_UNAVAILABLE);
    }
  }

  private Response executeIdempotentGet(Request request) throws IOException {
    IOException lastFailure = null;
    for (int attempt = 0; attempt < IDEMPOTENT_GET_MAX_ATTEMPTS; attempt++) {
      try {
        Response response = http.newCall(request).execute();
        if (attempt + 1 < IDEMPOTENT_GET_MAX_ATTEMPTS && isTransientStatus(response.code())) {
          response.close();
          sleepRetryBackoff();
          continue;
        }
        return response;
      } catch (IOException failure) {
        lastFailure = failure;
        if (attempt + 1 >= IDEMPOTENT_GET_MAX_ATTEMPTS || Thread.currentThread().isInterrupted()) {
          throw failure;
        }
        sleepRetryBackoff();
      }
    }
    throw lastFailure != null ? lastFailure : new IOException("Idempotent GET failed");
  }

  private static boolean isTransientStatus(int code) {
    return code == 502 || code == 503 || code == 504;
  }

  private static void sleepRetryBackoff() throws InterruptedIOException {
    try {
      Thread.sleep(IDEMPOTENT_GET_RETRY_DELAY_MS);
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      throw new InterruptedIOException("Interrupted during control GET retry");
    }
  }

  private Request applyProxy(String owner, Request directRequest) {
    Optional<OutboundProxyConfig> resolved = resolveProxy(owner);
    if (resolved.isEmpty()) {
      return directRequest;
    }
    OutboundProxyConfig proxy = resolved.get();
    return directRequest
        .newBuilder()
        .url(proxy.proxyUri(directRequest.url().toString()).toString())
        .header(OutboundProxyConfig.PROXY_AUTH_HEADER, proxy.bearerHeaderValue())
        .build();
  }

  private Optional<OutboundProxyConfig> resolveProxy(String owner) {
    if (proxyResolver == null) {
      return Optional.empty();
    }
    try {
      return proxyResolver.resolve(owner);
    } catch (RuntimeException ignored) {
      // 控制面核验与资源回收在代理读取异常时安全退回直连，防止阻塞既有实例释放。
      return Optional.empty();
    }
  }

  private boolean valid(String id) {
    return id != null && id.matches("[a-zA-Z0-9_-]{1,100}");
  }

  @PreDestroy
  public void close() {
    http.dispatcher().cancelAll();
    http.dispatcher().executorService().shutdown();
    http.connectionPool().evictAll();
  }
}
