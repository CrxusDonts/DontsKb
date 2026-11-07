package com.donts.backend.agent.infrastructure.mcp.transport;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Authenticator;
import java.net.CookieHandler;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.Socket;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodySubscriber;
import java.nio.ByteBuffer;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executor;
import java.util.concurrent.Flow;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSession;
import lombok.AccessLevel;
import lombok.RequiredArgsConstructor;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.SchemePortResolver;
import org.apache.hc.client5.http.classic.methods.HttpUriRequestBase;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.config.TlsConfig;
import org.apache.hc.client5.http.impl.DefaultSchemePortResolver;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.DefaultHttpClientConnectionOperator;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManager;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.client5.http.impl.routing.DefaultRoutePlanner;
import org.apache.hc.client5.http.io.HttpClientConnectionOperator;
import org.apache.hc.client5.http.ssl.TlsSocketStrategy;
import org.apache.hc.core5.http.ClassicHttpResponse;
import org.apache.hc.core5.http.ContentType;
import org.apache.hc.core5.http.Header;
import org.apache.hc.core5.http.config.RegistryBuilder;
import org.apache.hc.core5.http.io.SocketConfig;
import org.apache.hc.core5.http.io.entity.ByteArrayEntity;
import org.apache.hc.core5.io.CloseMode;
import org.apache.hc.core5.util.Timeout;

/**
 * SDK所需HttpClient接口的有界适配，真正socket使用已校验InetAddress，保留Host/SNI/证书校验。
 */
@RequiredArgsConstructor(access = AccessLevel.PACKAGE)
final class PinnedMcpHttpClient extends HttpClient {
  /**
   * 整个进程允许同时执行的MCP真实HTTP请求上限。
   */
  private static final Semaphore SLOTS = new Semaphore(16);

  /**
   * 统一触发请求总时限并取消真实请求的守护调度器。
   */
  private static final ScheduledThreadPoolExecutor DEADLINES =
      new ScheduledThreadPoolExecutor(
          1,
          r -> {
            Thread t = new Thread(r, "agent-mcp-deadlines");
            t.setDaemon(true);
            return t;
          });

  static {
    DEADLINES.setRemoveOnCancelPolicy(true);
  }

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
   * 尚未释放真实socket的请求集合，关闭时逐一取消。
   */
  private final Set<PendingRequest> active = ConcurrentHashMap.newKeySet();

  /**
   * 客户端是否已关闭；关闭后拒绝新请求。
   */
  private volatile boolean closed;

  @Override
  public <T> HttpResponse<T> send(HttpRequest request, HttpResponse.BodyHandler<T> handler)
      throws IOException, InterruptedException {
    CompletableFuture<HttpResponse<T>> pending = sendAsync(request, handler);
    try {
      return pending.get();
    } catch (ExecutionException e) {
      throw new IOException("MCP transport unavailable", e.getCause());
    } catch (InterruptedException e) {
      pending.cancel(true);
      throw e;
    }
  }

  @Override
  public synchronized <T> CompletableFuture<HttpResponse<T>> sendAsync(
      HttpRequest request, HttpResponse.BodyHandler<T> handler) {
    // 1. 总并发额度覆盖真实socket生命周期，不能因Future提前完成而释放容量。
    if (closed || !SLOTS.tryAcquire()) {
      return CompletableFuture.failedFuture(
          new RejectedExecutionException("MCP transport capacity"));
    }
    CompletableFuture<HttpResponse<T>> result = new CompletableFuture<HttpResponse<T>>();
    PendingRequest pending = new PendingRequest(result);
    active.add(pending);
    // 2. 完整请求期限触发真实请求与线程取消，不仅结束等待Future。
    ScheduledFuture<?> deadline =
        DEADLINES.schedule(
            () -> {
              result.completeExceptionally(new IOException("MCP transport deadline"));
              pending.cancel();
            },
            20,
            TimeUnit.SECONDS);
    result.whenComplete(
        (v, e) -> {
          if (e != null) {
            pending.cancel();
          }
        });
    Thread runner =
        Thread.ofVirtual()
            .name("agent-mcp-http")
            .unstarted(
                () -> {
                  try {
                    pending.check();
                    execute(request, handler, result, pending);
                  } catch (Exception error) {
                    result.completeExceptionally(new IOException("MCP transport unavailable"));
                  } finally {
                    deadline.cancel(false);
                    active.remove(pending);
                    SLOTS.release();
                  }
                });
    pending.thread.set(runner);
    runner.start();
    return result;
  }

  /**
   * 响应Future可能在收到头时完成；取消句柄仍须持有活跃socket，直到真实读取结束。
   */
  @RequiredArgsConstructor(access = AccessLevel.PRIVATE)
  private static final class PendingRequest {
    /**
     * 向SDK返回响应或失败的异步结果。
     */
    private final CompletableFuture<?> result;

    /**
     * 当前真实HTTP请求句柄，用于中断底层socket操作。
     */
    private final AtomicReference<HttpUriRequestBase> current = new AtomicReference<>();

    /**
     * 执行当前请求的虚拟线程，取消时同时中断。
     */
    private final AtomicReference<Thread> thread = new AtomicReference<>();

    /**
     * 当前订阅或请求是否已取消，防止继续读取或重复取消。
     */
    private final AtomicBoolean cancelled = new AtomicBoolean();

    private void cancel() {
      if (!cancelled.compareAndSet(false, true)) {
        return;
      }
      result.cancel(true);
      HttpUriRequestBase q = current.get();
      if (q != null) {
        q.cancel();
      }
      Thread t = thread.get();
      if (t != null) {
        t.interrupt();
      }
    }

    private void check() throws IOException {
      if (cancelled.get()) {
        throw new IOException("MCP transport cancelled");
      }
    }
  }

  @Override
  public <T> CompletableFuture<HttpResponse<T>> sendAsync(
      HttpRequest r, HttpResponse.BodyHandler<T> h, HttpResponse.PushPromiseHandler<T> ignored) {
    return sendAsync(r, h);
  }

  private <T> void execute(
      HttpRequest request,
      HttpResponse.BodyHandler<T> handler,
      CompletableFuture<HttpResponse<T>> result,
      PendingRequest pending)
      throws Exception {
    // 1. 发送前只解析并验证一次DNS；socket直接使用已批准地址，不回退系统DNS。
    InetAddress[] addresses = McpEndpointPolicy.addresses(endpoint.toString(), local);
    byte[] requestBody =
        request.bodyPublisher().isPresent() ? body(request.bodyPublisher().get()) : null;
    pending.check();
    PoolingHttpClientConnectionManager manager = connections(addresses);
    Timeout timeout = Timeout.ofSeconds(5);
    HttpUriRequestBase q = new HttpUriRequestBase(request.method(), request.uri());
    pending.current.set(q);
    if (pending.cancelled.get()) {
      q.cancel();
    }
    request
        .headers()
        .map()
        .forEach((name, values) -> values.forEach(value -> q.addHeader(name, value)));
    if (requestBody != null) {
      q.setEntity(new ByteArrayEntity(requestBody, ContentType.APPLICATION_JSON));
    }
    CloseableHttpClient client =
        HttpClients.custom()
            .setConnectionManager(manager)
            .setRoutePlanner(new DefaultRoutePlanner(DefaultSchemePortResolver.INSTANCE))
            .disableAutomaticRetries()
            .disableRedirectHandling()
            .disableCookieManagement()
            .disableAuthCaching()
            .disableConnectionState()
            .disableContentCompression()
            .setDefaultRequestConfig(
                RequestConfig.custom()
                    .setAuthenticationEnabled(false)
                    .setRedirectsEnabled(false)
                    .setProtocolUpgradeEnabled(false)
                    .setConnectionRequestTimeout(timeout)
                    .setResponseTimeout(Timeout.ofSeconds(20))
                    .build())
            .build();
    try {
      // 2. 真正发送前再次授权并检查取消，然后通知调用方进入可能产生副作用的边界。
      authorize.run();
      pending.check();
      dispatch.accept(requestBody);
      try (ClassicHttpResponse response = client.executeOpen(null, q, null)) {
        LinkedHashMap<String, List<String>> map = new LinkedHashMap<String, List<String>>();
        for (Header h : response.getHeaders()) {
          map.computeIfAbsent(h.getName(), ignored -> new ArrayList<>()).add(h.getValue());
        }
        HttpHeaders headers = HttpHeaders.of(map, (a, b) -> true);
        int status = response.getCode();
        BodySubscriber<T> subscriber = handler.apply(new ResponseInfo(status, headers));
        subscriber
            .getBody()
            .whenComplete(
                (value, error) -> {
                  if (error != null) {
                    result.completeExceptionally(new IOException("MCP response unavailable"));
                  } else {
                    result.complete(new Response<>(status, request, headers, value));
                  }
                });
        // 3. 按SDK订阅背压读取响应；取消仍保留真实请求句柄直到socket关闭。
        BodySubscription subscription = new BodySubscription(q);
        subscriber.onSubscribe(subscription);
        try (InputStream input =
            response.getEntity() == null
                ? InputStream.nullInputStream()
                : response.getEntity().getContent()) {
          byte[] chunk = new byte[8192];
          while (subscription.demand()) {
            int count = input.read(chunk);
            if (count < 0) {
              subscriber.onComplete();
              return;
            }
            subscriber.onNext(List.of(ByteBuffer.wrap(Arrays.copyOf(chunk, count))));
          }
          subscriber.onError(new IOException("MCP response cancelled"));
        } catch (Exception e) {
          subscriber.onError(new IOException("MCP response unavailable"));
        }
      }
    } finally {
      q.cancel();
      client.close(CloseMode.IMMEDIATE);
      manager.close(CloseMode.IMMEDIATE);
    }
  }

  private PoolingHttpClientConnectionManager connections(InetAddress[] approved) {
    String host = endpoint.getHost();
    DnsResolver pinned =
        new DnsResolver() {
          public InetAddress[] resolve(String requested) throws UnknownHostException {
            if (!requested.equalsIgnoreCase(host)) {
              throw new UnknownHostException("Unapproved host");
            }
            return approved.clone();
          }

          public String resolveCanonicalHostname(String requested) throws UnknownHostException {
            if (!requested.equalsIgnoreCase(host)) {
              throw new UnknownHostException("Unapproved host");
            }
            return host;
          }
        };
    PoolingHttpClientConnectionManagerBuilder builder =
        new PoolingHttpClientConnectionManagerBuilder() {
          @Override
          protected HttpClientConnectionOperator createConnectionOperator(
              SchemePortResolver scheme, DnsResolver dns, TlsSocketStrategy tls) {
            return new DefaultHttpClientConnectionOperator(
                proxy -> new Socket(Proxy.NO_PROXY),
                scheme,
                dns,
                RegistryBuilder.<TlsSocketStrategy>create().register("https", tls).build());
          }
        };
    return builder
        .setDnsResolver(pinned)
        .setMaxConnTotal(1)
        .setMaxConnPerRoute(1)
        .setDefaultConnectionConfig(
            ConnectionConfig.custom()
                .setConnectTimeout(Timeout.ofSeconds(5))
                .setSocketTimeout(Timeout.ofSeconds(20))
                .build())
        .setDefaultSocketConfig(SocketConfig.custom().setSoTimeout(Timeout.ofSeconds(20)).build())
        .setDefaultTlsConfig(TlsConfig.custom().setHandshakeTimeout(Timeout.ofSeconds(5)).build())
        .build();
  }

  private static byte[] body(HttpRequest.BodyPublisher publisher) throws Exception {
    CompletableFuture<byte[]> done = new CompletableFuture<byte[]>();
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    publisher.subscribe(
        new Flow.Subscriber<ByteBuffer>() {
          /**
           * 上游订阅句柄，用于传递背压与取消。
           */
          private Flow.Subscription subscription;

          public void onSubscribe(Flow.Subscription s) {
            subscription = s;
            s.request(Long.MAX_VALUE);
          }

          public void onNext(ByteBuffer value) {
            if (out.size() + value.remaining() > 65536) {
              subscription.cancel();
              done.completeExceptionally(new IOException("MCP request byte budget"));
              return;
            }
            byte[] bytes = new byte[value.remaining()];
            value.get(bytes);
            out.writeBytes(bytes);
          }

          public void onError(Throwable e) {
            done.completeExceptionally(new IOException("MCP request unavailable"));
          }

          public void onComplete() {
            done.complete(out.toByteArray());
          }
        });
    return done.get(5, TimeUnit.SECONDS);
  }

  @RequiredArgsConstructor(access = AccessLevel.PRIVATE)
  private static final class BodySubscription implements Flow.Subscription {
    /**
     * 当前真实HTTP请求，取消订阅时同步中止。
     */
    private final HttpUriRequestBase request;

    /**
     * 下游尚未消费的数据块请求数量。
     */
    private long requested;

    /**
     * 当前订阅或请求是否已取消，防止继续读取或重复取消。
     */
    private boolean cancelled;

    public synchronized void request(long amount) {
      if (amount <= 0) {
        cancel();
        return;
      }
      requested = amount > Long.MAX_VALUE - requested ? Long.MAX_VALUE : requested + amount;
      notifyAll();
    }

    public synchronized void cancel() {
      cancelled = true;
      request.cancel();
      notifyAll();
    }

    private synchronized boolean demand() throws InterruptedException {
      while (requested == 0 && !cancelled) {
        wait();
      }
      if (cancelled) {
        return false;
      }
      if (requested != Long.MAX_VALUE) {
        requested--;
      }
      return true;
    }
  }

  /**
   * SDK响应体处理器需要的响应头元信息。
   *
   * @param statusCode 真实远程HTTP状态码。
   * @param headers 真实远程响应头。
   */
  private record ResponseInfo(int statusCode, HttpHeaders headers)
      implements HttpResponse.ResponseInfo {
    public Version version() {
      return Version.HTTP_1_1;
    }
  }

  /**
   * 将真实HTTP响应适配为SDK要求的JDK响应对象。
   *
   * @param statusCode 真实远程HTTP状态码。
   * @param request 本次已校验端点的原始请求。
   * @param headers 真实远程响应头。
   * @param body SDK响应体处理器产生的结果。
   * @param <T> SDK响应体类型。
   */
  private record Response<T>(int statusCode, HttpRequest request, HttpHeaders headers, T body)
      implements HttpResponse<T> {
    public Optional<HttpResponse<T>> previousResponse() {
      return Optional.empty();
    }

    public Optional<SSLSession> sslSession() {
      return Optional.empty();
    }

    public URI uri() {
      return request.uri();
    }

    public Version version() {
      return Version.HTTP_1_1;
    }
  }

  @Override
  public void shutdownNow() {
    close();
  }

  @Override
  public synchronized void close() {
    closed = true;
    for (PendingRequest pending : active) {
      pending.cancel();
    }
  }

  @Override
  public Optional<CookieHandler> cookieHandler() {
    return Optional.empty();
  }

  @Override
  public Optional<Duration> connectTimeout() {
    return Optional.of(Duration.ofSeconds(5));
  }

  @Override
  public Redirect followRedirects() {
    return Redirect.NEVER;
  }

  @Override
  public Optional<ProxySelector> proxy() {
    return Optional.of(HttpClient.Builder.NO_PROXY);
  }

  @Override
  public Optional<Authenticator> authenticator() {
    return Optional.empty();
  }

  @Override
  public Version version() {
    return Version.HTTP_1_1;
  }

  @Override
  public Optional<Executor> executor() {
    return Optional.empty();
  }

  @Override
  public SSLContext sslContext() {
    try {
      return SSLContext.getDefault();
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  @Override
  public SSLParameters sslParameters() {
    return sslContext().getDefaultSSLParameters();
  }
}
