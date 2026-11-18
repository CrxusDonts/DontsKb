package com.donts.backend.capture.infrastructure.preview;

import com.donts.backend.capture.application.preview.port.CapturePreviewWorkerPort;
import jakarta.annotation.PreDestroy;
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
   * 单任务短租约与有界抓取用例入站端口。
   */
  private final CapturePreviewWorkerPort service;

  /**
   * 单个虚拟线程等待数据库与抓取结果；不创建排队任务或扩大预览并发。
   */
  private final Thread worker =
      Thread.ofVirtual().name("capture-preview-jobs").unstarted(this::poll);

  /**
   * 停止标记独立于中断状态，防止依赖消费中断后再次认领任务。
   */
  private volatile boolean stopped;

  @EventListener(ApplicationReadyEvent.class)
  public synchronized void start() {
    if (!stopped && worker.getState() == Thread.State.NEW) {
      worker.start();
    }
  }

  @PreDestroy
  public synchronized void stop() {
    stopped = true;
    worker.interrupt();
  }

  private void poll() {
    while (!stopped) {
      try {
        // 首次就绪和每次任务完成后等待一秒，保持原固定延迟与单任务语义。
        TimeUnit.SECONDS.sleep(1);
        if (stopped) {
          return;
        }
        service.runOne();
      } catch (InterruptedException _) {
        // 应用关闭中断等待时结束轮询，不将关闭操作当作业务失败重试。
        Thread.currentThread().interrupt();
        return;
      } catch (RuntimeException _) {
        log.warn("网页预览任务暂未完成");
      }
    }
  }
}
