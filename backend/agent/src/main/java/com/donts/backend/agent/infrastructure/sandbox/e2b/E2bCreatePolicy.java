package com.donts.backend.agent.infrastructure.sandbox.e2b;

import com.donts.backend.common.json.JsonUtils;
import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import okhttp3.*;
import okio.*;

/**
 * 2.0.4未透出的创建约束：固定目的地、禁网、安全访问与单次派发。
 */
public final class E2bCreatePolicy implements Interceptor {
  /**
   * 允许的控制面主机。
   */
  static final String API_HOST = "api.e2b.app";

  /**
   * 流式响应捕获上限，不依赖上游Content-Length。
   */
  private static final long MAX_BYTES = 32L * 1024 * 1024;

  /**
   * 本次随机操作身份，不包含用户内容。
   */
  private final String operation;

  /**
   * 阻止SDK连接失败后的隐式重新创建。
   */
  private final AtomicBoolean created = new AtomicBoolean();

  /**
   * 恢复连接永远不得重新创建。
   */
  private final boolean mayCreate;

  /**
   * 原绝对到期，重连不能延长。
   */
  private final Instant deadline;

  /**
   * 是否允许沙箱出网；默认 false 禁网，开启时仍禁止公网入站。
   */
  private final boolean allowInternet;

  public E2bCreatePolicy(String operation) {
    this(operation, true, Instant.now().plusSeconds(600), false);
  }

  public E2bCreatePolicy(String operation, boolean mayCreate, Instant deadline) {
    this(operation, mayCreate, deadline, false);
  }

  public E2bCreatePolicy(
      String operation, boolean mayCreate, Instant deadline, boolean allowInternet) {
    this.operation = operation;
    this.mayCreate = mayCreate;
    this.deadline = deadline;
    this.allowInternet = allowInternet;
  }

  @Override
  public Response intercept(Chain chain) throws IOException {
    Request request = chain.request();
    String host = request.url().host();
    if (!request.url().isHttps() || !(host.equals(API_HOST) || host.endsWith(".e2b.app"))) {
      throw new IOException("Unexpected sandbox destination");
    }
    if (request.header("X-API-Key") != null && !host.equals(API_HOST)) {
      throw new IOException("Unexpected sandbox credential destination");
    }
    if (host.equals(API_HOST)
        && request.url().encodedPath().equals("/sandboxes")
        && request.method().equals("POST")) {
      request = creation(request);
    }
    if (host.equals(API_HOST)
        && request.method().equals("POST")
        && request.url().encodedPath().matches("/sandboxes/[a-zA-Z0-9_-]{1,100}/connect")) {
      long remaining = Duration.between(Instant.now(), deadline).toSeconds();
      if (remaining < 1) {
        throw new IOException("Sandbox deadline elapsed");
      }
      RequestBody connect =
          RequestBody.create(
              JsonUtils.toJson(Map.of("timeout", Math.min(600, remaining))),
              MediaType.get("application/json"));
      request = request.newBuilder().post(connect).build();
    }
    Response response = chain.proceed(request);
    if (response.isRedirect()) {
      response.close();
      throw new IOException("Sandbox redirect rejected");
    }
    ResponseBody original = response.body();
    if (original == null) {
      return response;
    }
    ResponseBody bounded =
        new ResponseBody() {
          /** 已受限的底层流，防止SDK先无界累积输出。 */
          private final BufferedSource input =
              Okio.buffer(
                  new ForwardingSource(original.source()) {
                    /** 该响应已读字节数。 */
                    private long used;

                    @Override
                    public long read(Buffer sink, long count) throws IOException {
                      long read = super.read(sink, Math.min(count, MAX_BYTES - used + 1));
                      if (read > 0) {
                        used += read;
                      }
                      if (used > MAX_BYTES) {
                        throw new IOException("Sandbox response limit");
                      }
                      return read;
                    }
                  });

          public MediaType contentType() {
            return original.contentType();
          }

          public long contentLength() {
            return original.contentLength();
          }

          public BufferedSource source() {
            return input;
          }
        };
    return response.newBuilder().body(bounded).build();
  }

  private Request creation(Request request) throws IOException {
    if (!mayCreate || !created.compareAndSet(false, true) || request.body() == null) {
      throw new IOException("Sandbox creation already dispatched");
    }
    Buffer input = new Buffer();
    request.body().writeTo(input);
    Map<?, ?> parsed = JsonUtils.fromJson(input.readUtf8(), Map.class);
    Map<String, Object> body = new LinkedHashMap<>();
    parsed.forEach((key, value) -> body.put((String) key, value));
    long remaining = Duration.between(Instant.now(), deadline).toSeconds();
    if (remaining < 1) {
      throw new IOException("Sandbox deadline elapsed");
    }
    body.put("timeout", Math.min(600, remaining));
    body.remove("allowInternetAccess");
    body.put("allow_internet_access", allowInternet);
    if (allowInternet) {
      body.put("network", Map.of("allowPublicTraffic", false));
    } else {
      body.put("network", Map.of("denyOut", List.of("0.0.0.0/0"), "allowPublicTraffic", false));
    }
    body.put("secure", true);
    body.put("metadata", Map.of("dontskb_operation", operation, "dontskb_role", "agent-code-v1"));
    RequestBody encoded =
        RequestBody.create(JsonUtils.toJson(body), MediaType.get("application/json"));
    return request.newBuilder().header("Idempotency-Key", operation).post(encoded).build();
  }
}
