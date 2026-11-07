package com.donts.backend.capture.infrastructure.preview;

import com.donts.backend.capture.application.preview.CapturePreviewService;
import jakarta.annotation.PreDestroy;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
@Slf4j
@ConditionalOnProperty(
    name = "backend.capture.preview.enabled",
    havingValue = "true",
    matchIfMissing = true)
public class CapturePreviewRunner {
  /**
   * 单任务短租约与有界抓取用例。
   */
  private final CapturePreviewService service;

  /**
   * 单后台线程，首次创建提交后才轮询可见任务，不阻塞创建HTTP。
   */
  private final ScheduledExecutorService worker =
      Executors.newSingleThreadScheduledExecutor(
          task -> {
            Thread thread = new Thread(task, "capture-preview-jobs");
            thread.setDaemon(true);
            return thread;
          });

  @EventListener(ApplicationReadyEvent.class)
  public void start() {
    worker.scheduleWithFixedDelay(
        () -> {
          try {
            service.runOne();
          } catch (RuntimeException failure) {
            log.warn("网页预览任务暂未完成");
          }
        },
        1,
        1,
        TimeUnit.SECONDS);
  }

  @PreDestroy
  public void stop() {
    worker.shutdownNow();
  }
}
