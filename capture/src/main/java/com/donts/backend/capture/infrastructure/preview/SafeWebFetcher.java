package com.donts.backend.capture.infrastructure.preview;

import com.donts.backend.capture.application.preview.port.WebPageFetcher;
import com.donts.backend.capture.domain.preview.model.PreviewError;
import com.donts.backend.capture.domain.preview.model.PreviewFailure;
import com.donts.backend.capture.domain.preview.model.PublicWebTarget;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.time.Duration;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/** 全程deadline包括DNS、每次跳转、连接和body；阻塞DNS最多占用四个专用线程。 */
@Component
public class SafeWebFetcher implements AutoCloseable, WebPageFetcher {
  /**
   * 最大原始HTML字节，不接受压缩体避免解压预算旁路。
   */
  public static final int MAX_BYTES = 2 * 1024 * 1024;

  /**
   * 本次首次解析DNS，连接阶段绝不再查询。
   */
  private final Resolver resolver;

  /**
   * 单跳成熟HTTP适配。
   */
  private final WebTransport transport;

  /**
   * 包含DNS和完整响应的总时间预算。
   */
  private final Duration deadline;

  /**
   * 有界隔离池，无排队；不可中断的系统DNS也不能无限创建线程。
   */
  private final ThreadPoolExecutor executor;

  @Autowired
  public SafeWebFetcher(ApachePinnedTransport transport) {
    this(InetAddress::getAllByName, transport, Duration.ofSeconds(15));
  }

  public SafeWebFetcher(Resolver resolver, WebTransport transport, Duration deadline) {
    if (deadline == null || deadline.isZero() || deadline.isNegative()) {
      throw new IllegalArgumentException("Positive deadline required");
    }
    this.resolver = resolver;
    this.transport = transport;
    this.deadline = deadline;
    this.executor =
        new ThreadPoolExecutor(
            0,
            4,
            30,
            TimeUnit.SECONDS,
            new SynchronousQueue<>(),
            task -> {
              Thread thread = new Thread(task, "capture-web-preview");
              thread.setDaemon(true);
              return thread;
            });
  }

  public FetchedPage fetch(String source) {
    URI first = PublicWebTarget.parse(source);
    Future<FetchedPage> running;
    try {
      running = executor.submit(() -> fetchBounded(first));
    } catch (RejectedExecutionException _) {
      throw new PreviewFailure(PreviewError.NETWORK_ERROR);
    }
    try {
      return running.get(deadline.toMillis(), TimeUnit.MILLISECONDS);
    } catch (TimeoutException _) {
      running.cancel(true);
      throw new PreviewFailure(PreviewError.NETWORK_ERROR);
    } catch (InterruptedException _) {
      running.cancel(true);
      Thread.currentThread().interrupt();
      throw new PreviewFailure(PreviewError.NETWORK_ERROR);
    } catch (ExecutionException failure) {
      if (failure.getCause() instanceof PreviewFailure expected) {
        throw expected;
      }
      throw new PreviewFailure(PreviewError.NETWORK_ERROR);
    }
  }

  private FetchedPage fetchBounded(URI first) throws IOException, InterruptedException {
    URI target = first;
    long end = System.nanoTime() + deadline.toNanos();
    for (int hop = 0; hop <= 5; hop++) {
      if (Thread.currentThread().isInterrupted() || System.nanoTime() >= end) {
        throw new PreviewFailure(PreviewError.NETWORK_ERROR);
      }
      InetAddress address = resolvePublicAddress(target);
      Duration remaining = Duration.ofNanos(end - System.nanoTime());
      if (remaining.isZero() || remaining.isNegative()) {
        throw new PreviewFailure(PreviewError.NETWORK_ERROR);
      }
      WebTransport.Response response = transport.get(target, address, remaining);
      if (Set.of(301, 302, 303, 307, 308).contains(response.status())) {
        target = redirectTarget(target, response, hop);
        continue;
      }
      requireHtml(response.status(), response.headers());
      if (response.bytes().length > MAX_BYTES) {
        throw new PreviewFailure(PreviewError.TOO_LARGE);
      }
      return new FetchedPage(target, response.headers().get("content-type"), response.bytes());
    }
    throw new PreviewFailure(PreviewError.TOO_MANY_REDIRECTS);
  }

  private URI redirectTarget(URI target, WebTransport.Response response, int hop) {
    if (hop == 5) {
      throw new PreviewFailure(PreviewError.TOO_MANY_REDIRECTS);
    }
    String location = response.headers().get("location");
    if (location == null) {
      throw new PreviewFailure(PreviewError.HTTP_4XX);
    }
    return PublicWebTarget.parse(target.resolve(location).toString());
  }

  private InetAddress resolvePublicAddress(URI target)
      throws UnknownHostException, InterruptedException {
    String host = PublicWebTarget.host(target);
    InetAddress[] addresses = resolver.resolve(host);
    if (addresses == null || addresses.length == 0 || addresses.length > 16) {
      throw new PreviewFailure(PreviewError.BLOCKED_TARGET);
    }
    for (InetAddress address : addresses) {
      if (!PublicWebTarget.isPublic(address)) {
        throw new PreviewFailure(PreviewError.BLOCKED_TARGET);
      }
    }
    return addresses[0];
  }

  public static void requireHtml(int status, Map<String, String> headers) {
    if (status >= 500) {
      throw new PreviewFailure(PreviewError.HTTP_5XX);
    }
    if (status < 200 || status >= 300) {
      throw new PreviewFailure(PreviewError.HTTP_4XX);
    }
    String contentType = headers.getOrDefault("content-type", "").toLowerCase(Locale.ROOT);
    String encoding = headers.getOrDefault("content-encoding", "identity");
    if (!(contentType.matches("(?:text/html|application/xhtml\\+xml)(?:\\s*;.*)?"))
        || !encoding.equalsIgnoreCase("identity")) {
      throw new PreviewFailure(PreviewError.NON_HTML);
    }
    if (headers.containsKey("content-length")) {
      try {
        long length = Long.parseLong(headers.get("content-length"));
        if (length < 0) {
          throw new PreviewFailure(PreviewError.NON_HTML);
        }
        if (length > MAX_BYTES) {
          throw new PreviewFailure(PreviewError.TOO_LARGE);
        }
      } catch (NumberFormatException _) {
        throw new PreviewFailure(PreviewError.NON_HTML);
      }
    }
  }

  @Override
  @PreDestroy
  public void close() {
    executor.shutdownNow();
  }

  /**
   * @param host 实际目标域名
   * @return DNS返回的全部地址
   */
  @FunctionalInterface
  public interface Resolver {
    InetAddress[] resolve(String host) throws UnknownHostException, InterruptedException;
  }
}
