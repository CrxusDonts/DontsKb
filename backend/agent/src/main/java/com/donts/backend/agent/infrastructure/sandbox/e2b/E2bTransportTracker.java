package com.donts.backend.agent.infrastructure.sandbox.e2b;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.util.concurrent.atomic.AtomicBoolean;
import okhttp3.Call;
import okhttp3.EventListener;
import okhttp3.HttpUrl;
import okhttp3.Request;

/**
 * 追踪单个 E2B 会话的 HTTP 传输阶段，区分发送前建连失败与已派发创建请求的丢响应。
 */
public final class E2bTransportTracker extends EventListener {
  /** 失败阶段前缀，避免重复拼接。 */
  private static final String FAILED_PREFIX = "failed:";

  /** 是否已开始向 E2B 控制面发送 POST /sandboxes 请求头。 */
  private final AtomicBoolean creationRequestSent = new AtomicBoolean();

  /** 最近观察到的网络传输阶段（仅安全标签，不含域名以外 URL 或凭据）。 */
  private volatile String lastPhase = "idle";

  /** 创建请求头是否已经开始发送。 */
  public boolean isCreationRequestSent() {
    return creationRequestSent.get();
  }

  /** 返回当前或失败时的网络传输阶段标签。 */
  public String lastPhase() {
    return lastPhase;
  }

  @Override
  public void dnsStart(Call call, String domainName) {
    lastPhase = "dns";
  }

  @Override
  public void connectStart(Call call, InetSocketAddress inetSocketAddress, Proxy proxy) {
    lastPhase = "tcp_connect";
  }

  @Override
  public void secureConnectStart(Call call) {
    lastPhase = "tls_handshake";
  }

  @Override
  public void requestHeadersStart(Call call) {
    lastPhase = "request_headers";
    Request request = call.request();
    if ("POST".equals(request.method()) && isCreationUrl(request.url())) {
      creationRequestSent.set(true);
    }
  }

  private static boolean isCreationUrl(HttpUrl url) {
    if (url.isHttps()
        && E2bCreatePolicy.API_HOST.equals(url.host())
        && "/sandboxes".equals(url.encodedPath())) {
      return true;
    }
    String path = url.encodedPath();
    if ("/proxy".equals(path) || path.endsWith("/proxy")) {
      String targetParam = url.queryParameter("url");
      HttpUrl target = targetParam == null ? null : HttpUrl.parse(targetParam);
      return target != null
          && target.isHttps()
          && E2bCreatePolicy.API_HOST.equals(target.host())
          && "/sandboxes".equals(target.encodedPath());
    }
    return false;
  }

  @Override
  public void requestBodyStart(Call call) {
    lastPhase = "request_body";
  }

  @Override
  public void responseHeadersStart(Call call) {
    lastPhase = "response_headers";
  }

  @Override
  public void responseBodyStart(Call call) {
    lastPhase = "response_body";
  }

  @Override
  public void callEnd(Call call) {
    lastPhase = "completed";
  }

  @Override
  public void callFailed(Call call, IOException ioe) {
    String phase = lastPhase;
    if (!phase.startsWith(FAILED_PREFIX)) {
      lastPhase = FAILED_PREFIX + phase;
    }
  }
}
