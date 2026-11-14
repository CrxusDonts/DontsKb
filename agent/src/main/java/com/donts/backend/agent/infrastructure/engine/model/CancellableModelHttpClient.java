package com.donts.backend.agent.infrastructure.engine.model;

import com.openai.core.RequestOptions;
import com.openai.core.http.HttpClient;
import com.openai.core.http.HttpRequest;
import com.openai.core.http.HttpResponse;
import java.io.IOException;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import okhttp3.Call;
import okhttp3.EventListener;
import okhttp3.OkHttpClient;

/**
 * 单次订阅的真实 Call 所有权；复用受控连接池，取消覆盖响应头前与读取流阶段。
 */
public final class CancellableModelHttpClient implements HttpClient {
  /**
   * 继续复用官方 SDK 的 HTTP 编解码，不自行实现协议。
   */
  private final HttpClient delegate;

  /**
   * 仅属于当前订阅的网络调用。
   */
  private final Set<Call> calls = new HashSet<>();

  /**
   * 与注册调用在同一锁内检查，防止取消后迟到启动。
   */
  private boolean closed;

  public CancellableModelHttpClient(OkHttpClient shared) {
    EventListener listener =
        new EventListener() {
          @Override
          public void callStart(Call call) {
            register(call);
          }

          @Override
          public void callEnd(Call call) {
            remove(call);
          }

          @Override
          public void callFailed(Call call, IOException error) {
            remove(call);
          }
        };
    OkHttpClient client =
        shared
            .newBuilder()
            .eventListener(listener)
            .addInterceptor(new ResponsesUsageCompatibility())
            .build();
    // SDK 4.52.0 此构造器的 Java 字节码可见；固定版本耦合与升级验收见 ADR 0014。
    delegate = new com.openai.client.okhttp.OkHttpClient(client);
  }

  private synchronized void register(Call call) {
    if (closed) {
      call.cancel();
    } else {
      calls.add(call);
    }
  }

  private synchronized void remove(Call call) {
    calls.remove(call);
  }

  @Override
  public HttpResponse execute(HttpRequest request, RequestOptions options) {
    return delegate.execute(request, options);
  }

  @Override
  public CompletableFuture<HttpResponse> executeAsync(HttpRequest request, RequestOptions options) {
    return delegate.executeAsync(request, options);
  }

  @Override
  public synchronized void close() {
    closed = true;
    for (Call call : calls) {
      call.cancel();
    }
    calls.clear();
    // 不调用 delegate.close()，其连接池和 dispatcher 由应用共享传输负责关闭。
  }
}
