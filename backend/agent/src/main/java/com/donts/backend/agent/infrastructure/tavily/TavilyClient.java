package com.donts.backend.agent.infrastructure.tavily;

import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.tavily.dto.*;
import com.donts.backend.agent.application.tavily.port.TavilyGateway;
import com.donts.backend.agent.infrastructure.serviceconfig.ToolServiceOutboundProxyResolver;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.donts.backend.common.net.OutboundProxyResolver;
import com.donts.backend.common.net.OutboundTargetPolicy;
import jakarta.annotation.PreDestroy;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.*;
import java.net.http.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.Flow;
import java.util.function.BooleanSupplier;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;

/**
 * 固定供应商HTTP适配：无重试/跳转/代理，有界并发、原始字节、绝对deadline及真实取消。
 */
@Component
public final class TavilyClient implements TavilyGateway, AutoCloseable {
  /**
   * 生产调用唯一允许的供应商origin。
   */
  private static final URI ENDPOINT = URI.create("https://api.tavily.com");

  /**
   * 原始响应预算，避免大网页耗尽进程内存。
   */
  private static final int MAX_BYTES = 524288;

  /**
   * 按可信账号读取请求内存中的冻结凭据。
   */
  private final ToolServiceConnections connections;

  /**
   * 可选按账号解析 Cloudflare 出站代理配置。
   */
  private final OutboundProxyResolver proxyResolver;

  /**
   * 固定端点；包内测试只可替换为字面量回环。
   */
  private final URI endpoint;

  /**
   * 包含完整响应体的绝对请求期限。
   */
  private final Duration timeout;

  /**
   * HTTP内部任务使用虚拟线程，调用总量另有信号量限制。
   */
  private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();

  /**
   * 每个服务最多4个进行中的供应商请求，无隐式排队。
   */
  private final Semaphore slots = new Semaphore(4);

  /**
   * 关闭时取消所有仍在进行的实际连接。
   */
  private final Set<CompletableFuture<?>> pending = ConcurrentHashMap.newKeySet();

  /**
   * 不带Cookie、隐式授权、代理和重定向的连接池。
   */
  private final HttpClient client;

  public TavilyClient(ToolServiceConnections connections) {
    this(
        connections,
        ENDPOINT,
        Duration.ofSeconds(60),
        owner -> ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
  }

  @Autowired
  public TavilyClient(ToolServiceConnections connections, OutboundProxyResolver proxyResolver) {
    this(connections, ENDPOINT, Duration.ofSeconds(60), proxyResolver);
  }

  TavilyClient(ToolServiceConnections connections, URI endpoint, Duration timeout) {
    this(
        connections,
        endpoint,
        timeout,
        owner -> ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
  }

  TavilyClient(
      ToolServiceConnections connections,
      URI endpoint,
      Duration timeout,
      OutboundProxyResolver proxyResolver) {
    if (!endpoint.equals(ENDPOINT)
        && !(endpoint.getHost().equals("127.0.0.1") && endpoint.getScheme().equals("http"))) {
      throw new IllegalArgumentException("Tavily endpoint denied");
    }
    this.connections = connections;
    this.proxyResolver = proxyResolver;
    this.endpoint = endpoint;
    this.timeout = timeout;
    HttpClient.Builder builder =
        HttpClient.newBuilder()
            .executor(executor)
            .connectTimeout(Duration.ofSeconds(15))
            .followRedirects(HttpClient.Redirect.NEVER);
    builder.proxy(
        new ProxySelector() {
          @Override
          public List<Proxy> select(URI uri) {
            return List.of(Proxy.NO_PROXY);
          }

          @Override
          public void connectFailed(URI uri, SocketAddress address, IOException error) {}
        });
    client = builder.build();
  }

  private static String reason(int status) {
    return switch (status) {
      case 401, 403 -> "unauthorized";
      case 429 -> "rate_limited";
      case 432, 433 -> "quota_exhausted";
      default -> "provider_http_" + status;
    };
  }

  @Override
  public boolean available(String owner, String taskId) {
    return connections.forTask(owner, taskId, ToolServiceProvider.TAVILY).isPresent();
  }

  @Override
  public String credentialVersion(String owner, String taskId) {
    return connections
        .forTask(owner, taskId, ToolServiceProvider.TAVILY)
        .orElseThrow(() -> new TavilyCallException("not_configured", false))
        .version();
  }

  @Override
  public TavilyResponse execute(
      String owner,
      String credentialVersion,
      TavilyRequest request,
      Runnable authorize,
      BooleanSupplier active) {
    ToolServiceConnection connection =
        connections.pinned(owner, ToolServiceProvider.TAVILY, credentialVersion);
    if (!slots.tryAcquire()) {
      throw new TavilyCallException("busy", false);
    }
    CompletableFuture<HttpResponse<byte[]>> future = null;
    boolean dispatched = false;
    boolean creating = request.operation() == TavilyOperation.RESEARCH;
    try {
      Optional<OutboundProxyConfig> proxy = resolveProxyIfHttps(owner);
      if (proxy.isPresent() && !proxy.get().isLoopbackHttp()) {
        OutboundTargetPolicy.resolveEndpointAddresses(proxy.get().endpointUrl(), false);
      }
      HttpRequest outgoing = request(request, connection.apiKey(), proxy.orElse(null));
      if (!active.getAsBoolean()) {
        throw new CancellationException();
      }
      authorize.run();
      connections.pinned(owner, ToolServiceProvider.TAVILY, credentialVersion);
      dispatched = true;
      future = client.sendAsync(outgoing, info -> new LimitedBody());
      pending.add(future);
      HttpResponse<byte[]> response = await(future, active);
      int status = response.statusCode();
      if (status < 200 || status >= 300) {
        throw new TavilyCallException(reason(status), creating && status >= 500);
      }
      String body = new String(response.body(), StandardCharsets.UTF_8);
      if (body.contains(connection.apiKey())) {
        throw new TavilyCallException("invalid_response", creating);
      }
      return TavilyResponseReader.read(request.operation(), body);
    } catch (InterruptedException error) {
      Thread.currentThread().interrupt();
      throw new CancellationException();
    } catch (ExecutionException
        | TimeoutException
        | IllegalArgumentException
        | UnknownHostException error) {
      throw new TavilyCallException(
          error instanceof TimeoutException ? "timeout" : "transport_failed",
          creating && dispatched);
    } finally {
      if (future != null) {
        future.cancel(true);
        pending.remove(future);
      }
      slots.release();
    }
  }

  private Optional<OutboundProxyConfig> resolveProxyIfHttps(String owner) {
    if (proxyResolver == null || !"https".equalsIgnoreCase(endpoint.getScheme())) {
      return Optional.empty();
    }
    return proxyResolver.resolve(owner);
  }

  private HttpRequest request(TavilyRequest request, String apiKey, OutboundProxyConfig proxy) {
    String path = request.operation().getPath();
    if (request.operation() == TavilyOperation.RESULT) {
      path += UUID.fromString((String) request.parameters().get(TavilyRequest.PARAM_RESEARCH_ID));
    }
    URI targetUri = endpoint.resolve(path);
    URI actualUri = proxy == null ? targetUri : proxy.proxyUri(targetUri.toString());
    HttpRequest.Builder builder =
        HttpRequest.newBuilder(actualUri)
            .timeout(timeout)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + apiKey)
            .header(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE);
    if (proxy != null) {
      builder.header(OutboundProxyConfig.PROXY_AUTH_HEADER, proxy.bearerHeaderValue());
    }
    if (request.operation() == TavilyOperation.RESULT) {
      builder.GET();
    } else {
      builder
          .header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
          .POST(
              HttpRequest.BodyPublishers.ofString(
                  JsonUtils.toJson(request.parameters()), StandardCharsets.UTF_8));
    }
    return builder.build();
  }

  private HttpResponse<byte[]> await(
      CompletableFuture<HttpResponse<byte[]>> future, BooleanSupplier active)
      throws InterruptedException, ExecutionException, TimeoutException {
    long end = System.nanoTime() + timeout.toNanos();
    while (true) {
      if (!active.getAsBoolean()) {
        throw new CancellationException();
      }
      long remaining = end - System.nanoTime();
      if (remaining <= 0) {
        throw new TimeoutException();
      }
      try {
        return future.get(
            Math.min(remaining, TimeUnit.MILLISECONDS.toNanos(100)), TimeUnit.NANOSECONDS);
      } catch (TimeoutException error) {
        if (System.nanoTime() >= end) {
          throw error;
        }
      }
    }
  }

  @Override
  @PreDestroy
  public void close() {
    pending.forEach(future -> future.cancel(true));
    client.shutdownNow();
    executor.shutdownNow();
  }

  /**
   * 流式累计原始响应字节，在委托解析前执行硬上限。
   */
  private static final class LimitedBody implements HttpResponse.BodySubscriber<byte[]> {
    /**
     * 仅在不超过预算时保留的响应字节。
     */
    private final ByteArrayOutputStream body = new ByteArrayOutputStream();

    /**
     * 解析结果或硬上限错误。
     */
    private final CompletableFuture<byte[]> result = new CompletableFuture<>();

    /**
     * 上游真实网络订阅。
     */
    private Flow.Subscription subscription;

    @Override
    public CompletionStage<byte[]> getBody() {
      return result;
    }

    @Override
    public void onSubscribe(Flow.Subscription next) {
      subscription = next;
      next.request(1);
    }

    @Override
    public void onNext(List<ByteBuffer> buffers) {
      for (ByteBuffer buffer : buffers) {
        if ((long) body.size() + buffer.remaining() > MAX_BYTES) {
          subscription.cancel();
          result.completeExceptionally(new IOException("Tavily response limit"));
          return;
        }
        byte[] bytes = new byte[buffer.remaining()];
        buffer.get(bytes);
        body.writeBytes(bytes);
      }
      subscription.request(1);
    }

    @Override
    public void onError(Throwable error) {
      result.completeExceptionally(new IOException("Tavily body failed"));
    }

    @Override
    public void onComplete() {
      result.complete(body.toByteArray());
    }
  }
}
