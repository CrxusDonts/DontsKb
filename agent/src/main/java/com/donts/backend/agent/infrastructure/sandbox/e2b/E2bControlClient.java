package com.donts.backend.agent.infrastructure.sandbox.e2b;

import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxControl;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxProperties;
import com.donts.backend.common.json.JsonUtils;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.net.Proxy;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import lombok.RequiredArgsConstructor;
import okhttp3.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * 固定E2B控制面：严格核对原operation标签，DELETE后必须GET 404。
 */
@Component
@RequiredArgsConstructor
public class E2bControlClient implements SandboxControl {
  /**
   * 固定目的主机。
   */
  private static final String ROOT = "https://api.e2b.app";

  /**
   * 控制面认证头。
   */
  private static final String KEY = "X-API-Key";

  /**
   * 仅后端配置。
   */
  private final SandboxProperties properties;

  /**
   * 无代理、无跳转、无自动重试。
   */
  private final OkHttpClient http;

  @Autowired
  public E2bControlClient(SandboxProperties properties) {
    this.properties = properties;
    this.http =
        new OkHttpClient.Builder()
            .proxy(Proxy.NO_PROXY)
            .followRedirects(false)
            .followSslRedirects(false)
            .retryOnConnectionFailure(false)
            .connectTimeout(Duration.ofSeconds(10))
            .readTimeout(Duration.ofSeconds(15))
            .callTimeout(Duration.ofSeconds(20))
            .build();
  }

  /**
   * 短程序和持久任务共用原操作核实，不创建替代实例。
   */
  public void cleanup(String operation, String knownId) {
    boolean interrupted = Thread.interrupted();
    try {
      if (valid(knownId)) {
        kill(knownId);
        return;
      }
      List<RemoteSandboxRef> owned = findCreation(operation);
      for (RemoteSandboxRef remote : owned) {
        kill(remote.id());
      }
      if (!findCreation(operation).isEmpty()) {
        throw new SandboxFailure(SandboxFailureCode.SANDBOX_CLEANUP_PENDING);
      }
    } finally {
      if (interrupted) {
        Thread.currentThread().interrupt();
      }
    }
  }

  @Override
  public List<RemoteSandboxRef> findCreation(String operation) {
    if (operation == null || !operation.matches("[a-zA-Z0-9_-]{1,100}")) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_OPERATION_INVALID);
    }
    HttpUrl root = Objects.requireNonNull(HttpUrl.parse(ROOT + "/v2/sandboxes"));
    HttpUrl url =
        root.newBuilder()
            .addQueryParameter("metadata", "dontskb_operation=" + operation)
            .addQueryParameter("limit", "100")
            .build();
    Request request = new Request.Builder().url(url).header(KEY, properties.getE2bApiKey()).build();
    try (Response response = http.newCall(request).execute()) {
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
  public void kill(String remote) {
    if (!valid(remote)) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_ID_INVALID);
    }
    boolean interrupted = Thread.interrupted();
    try {
      Request remove =
          new Request.Builder()
              .url(ROOT + "/sandboxes/" + remote)
              .header(KEY, properties.getE2bApiKey())
              .delete()
              .build();
      try (Response response = http.newCall(remove).execute()) {
        if (!response.isSuccessful() && response.code() != 404) {
          throw new SandboxFailure(SandboxFailureCode.SANDBOX_CLEANUP_PENDING);
        }
      } catch (IOException | RuntimeException lostDelete) {
        /* 原ID的GET核实可解决DELETE响应丢失，绝不删除另一个实例。 */
      }
      Request verify =
          new Request.Builder()
              .url(ROOT + "/sandboxes/" + remote)
              .header(KEY, properties.getE2bApiKey())
              .build();
      try (Response response = http.newCall(verify).execute()) {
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
