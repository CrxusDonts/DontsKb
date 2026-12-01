package com.donts.backend.agent.infrastructure.mcp.transport;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.net.OutboundProxyConfig;
import java.io.IOException;
import java.net.*;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Executor;
import java.util.concurrent.Flow;
import java.util.function.Consumer;
import java.util.function.IntConsumer;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLParameters;
import lombok.AccessLevel;
import lombok.RequiredArgsConstructor;

/**
 * SDK HTTP边界：每次发送校验目标，限制原始响应字节，禁用重定向/代理与隐式凭据。
 */
@RequiredArgsConstructor(access = AccessLevel.PRIVATE)
public final class BoundedMcpHttpClient extends HttpClient {
  /**
   * 完成DNS绑定与真实取消的底层客户端。
   */
  private final HttpClient delegate;

  /**
   * 部署配置确定的唯一允许访问的MCP端点。
   */
  private final URI endpoint;

  /**
   * 是否显式允许本机回环HTTP端点，不允许普通私网。
   */
  private final boolean local;

  /** Reports only numeric upstream status, without response body or headers. */
  private final IntConsumer status;

  public static HttpClient.Builder builder(URI endpoint, boolean local) {
    return builder(endpoint, local, () -> {}, body -> {});
  }

  public static HttpClient.Builder builder(URI endpoint, boolean local, Runnable authorize) {
    return builder(endpoint, local, authorize, body -> {});
  }

  public static HttpClient.Builder builder(
      URI endpoint, boolean local, Runnable authorize, Consumer<byte[]> dispatch) {
    return builder(endpoint, local, authorize, dispatch, null, false);
  }

  public static HttpClient.Builder builder(
      URI endpoint,
      boolean local,
      Runnable authorize,
      Consumer<byte[]> dispatch,
      OutboundProxyConfig proxy,
      boolean allowProxyLoopback) {
    return builder(endpoint, local, authorize, dispatch, proxy, allowProxyLoopback, code -> {});
  }

  public static HttpClient.Builder builder(
      URI endpoint,
      boolean local,
      Runnable authorize,
      Consumer<byte[]> dispatch,
      OutboundProxyConfig proxy,
      boolean allowProxyLoopback,
      IntConsumer status) {
    return new Builder(endpoint, local, authorize, dispatch, proxy, allowProxyLoopback, status);
  }

  private <T> HttpResponse.BodyHandler<T> bounded(HttpResponse.BodyHandler<T> target) {
    return info -> {
      status.accept(info.statusCode());
      return new LimitedSubscriber<>(target.apply(info));
    };
  }

  public static void release(HttpClient.Builder builder) {
    if (builder instanceof Builder b && b.built != null) {
      b.built.shutdownNow();
    }
  }

  private void verify(HttpRequest request) {
    // 每次请求校验合法路径格式，并限定同一协议、主机与端口，阻止跨源携带凭据。
    URI uri = request.uri();
    if (!Objects.equals(uri.getScheme(), endpoint.getScheme())
        || !Objects.equals(uri.getHost(), endpoint.getHost())
        || uri.getPort() != endpoint.getPort()
        || uri.getRawUserInfo() != null
        || uri.getRawFragment() != null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    McpEndpointPolicy.parse(
        uri.getScheme() + "://" + uri.getRawAuthority() + uri.getRawPath(), local);
  }

  @Override
  public <T> HttpResponse<T> send(HttpRequest request, HttpResponse.BodyHandler<T> handler)
      throws IOException, InterruptedException {
    verify(request);
    return delegate.send(request, bounded(handler));
  }

  @Override
  public <T> CompletableFuture<HttpResponse<T>> sendAsync(
      HttpRequest request, HttpResponse.BodyHandler<T> handler) {
    verify(request);
    return delegate.sendAsync(request, bounded(handler));
  }

  @Override
  public <T> CompletableFuture<HttpResponse<T>> sendAsync(
      HttpRequest request,
      HttpResponse.BodyHandler<T> handler,
      HttpResponse.PushPromiseHandler<T> push) {
    return sendAsync(request, handler);
  }

  @Override
  public void close() {
    delegate.shutdownNow();
  }

  @Override
  public void shutdownNow() {
    delegate.shutdownNow();
  }

  @Override
  public void shutdown() {
    delegate.shutdown();
  }

  @Override
  public Optional<CookieHandler> cookieHandler() {
    return delegate.cookieHandler();
  }

  @Override
  public Optional<Duration> connectTimeout() {
    return delegate.connectTimeout();
  }

  @Override
  public Redirect followRedirects() {
    return delegate.followRedirects();
  }

  @Override
  public Optional<ProxySelector> proxy() {
    return delegate.proxy();
  }

  @Override
  public SSLContext sslContext() {
    return delegate.sslContext();
  }

  @Override
  public SSLParameters sslParameters() {
    return delegate.sslParameters();
  }

  @Override
  public Optional<Authenticator> authenticator() {
    return delegate.authenticator();
  }

  @Override
  public Version version() {
    return delegate.version();
  }

  @Override
  public Optional<Executor> executor() {
    return delegate.executor();
  }

  /**
   * 对SDK响应订阅实施原始字节预算，并保持背压与取消传播。
   *
   * @param <T> SDK响应体类型。
   */
  @RequiredArgsConstructor(access = AccessLevel.PRIVATE)
  private static final class LimitedSubscriber<T> implements HttpResponse.BodySubscriber<T> {
    /**
     * SDK提供的响应体订阅器，限额检查通过后才转发。
     */
    private final HttpResponse.BodySubscriber<T> target;

    /**
     * 上游订阅句柄，用于传递背压与取消。
     */
    private Flow.Subscription subscription;

    /**
     * 当前响应累计原始字节数，用于执行响应体上限。
     */
    private long bytes;

    /**
     * 订阅是否已经结束，避免重复转发终止信号。
     */
    private boolean finished;

    @Override
    public CompletionStage<T> getBody() {
      return target.getBody();
    }

    @Override
    public void onSubscribe(Flow.Subscription value) {
      subscription = value;
      target.onSubscribe(value);
    }

    @Override
    public void onNext(List<ByteBuffer> buffers) {
      if (finished) {
        return;
      }
      // 先累计原始响应字节，超限立即取消上游，不能等解码完成后才限制。
      for (ByteBuffer b : buffers) {
        bytes += b.remaining();
      }
      if (bytes > 524288) {
        finished = true;
        subscription.cancel();
        target.onError(new IOException("MCP response byte budget exceeded"));
      } else {
        target.onNext(buffers);
      }
    }

    @Override
    public void onError(Throwable error) {
      if (!finished) {
        finished = true;
        target.onError(error);
      }
    }

    @Override
    public void onComplete() {
      if (!finished) {
        finished = true;
        target.onComplete();
      }
    }
  }

  @RequiredArgsConstructor(access = AccessLevel.PRIVATE)
  private static final class Builder implements HttpClient.Builder {
    /**
     * 接收SDK构建参数的JDK构建器，安全敏感选项仍由本适配层限制。
     */
    private final HttpClient.Builder delegate = HttpClient.newBuilder();

    /**
     * 部署配置确定的唯一允许访问的MCP端点。
     */
    private final URI endpoint;

    /**
     * 是否显式允许本机回环HTTP端点，不允许普通私网。
     */
    private final boolean local;

    /**
     * 每次实际请求发送前重新校验当前授权的回调。
     */
    private final Runnable authorize;

    /**
     * 实际写入请求即将发送时通知持久化执行方的回调。
     */
    private final Consumer<byte[]> dispatch;

    /**
     * 可选出站代理配置；非空时通过 CF Worker {@code /proxy} 转发并钉住代理域名 DNS。
     */
    private final OutboundProxyConfig proxy;

    /**
     * 是否允许本机回环 HTTP 测试出站代理端点。
     */
    private final boolean allowProxyLoopback;

    /**
     * 最近构建的客户端，供SDK包装关闭时释放底层资源。
     */
    private HttpClient built;

    /** Caller-provided numeric response status observer. */
    private final IntConsumer status;

    @Override
    public HttpClient.Builder cookieHandler(CookieHandler value) {
      delegate.cookieHandler(value);
      return this;
    }

    @Override
    public HttpClient.Builder connectTimeout(Duration value) {
      delegate.connectTimeout(value);
      return this;
    }

    @Override
    public HttpClient.Builder sslContext(SSLContext value) {
      delegate.sslContext(value);
      return this;
    }

    @Override
    public HttpClient.Builder sslParameters(SSLParameters value) {
      delegate.sslParameters(value);
      return this;
    }

    @Override
    public HttpClient.Builder executor(Executor value) {
      delegate.executor(value);
      return this;
    }

    @Override
    public HttpClient.Builder followRedirects(HttpClient.Redirect value) {
      delegate.followRedirects(value);
      return this;
    }

    @Override
    public HttpClient.Builder version(HttpClient.Version value) {
      delegate.version(value);
      return this;
    }

    @Override
    public HttpClient.Builder priority(int value) {
      delegate.priority(value);
      return this;
    }

    @Override
    public HttpClient.Builder proxy(ProxySelector value) {
      delegate.proxy(value);
      return this;
    }

    @Override
    public HttpClient.Builder authenticator(Authenticator value) {
      delegate.authenticator(value);
      return this;
    }

    @Override
    public HttpClient.Builder localAddress(InetAddress value) {
      delegate.localAddress(value);
      return this;
    }

    @Override
    public HttpClient build() {
      built =
          new BoundedMcpHttpClient(
              new PinnedMcpHttpClient(
                  endpoint, local, authorize, dispatch, proxy, allowProxyLoopback),
              endpoint,
              local,
              status);
      return built;
    }
  }
}
