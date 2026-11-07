package com.donts.backend.capture.preview;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.capture.application.preview.CapturePreviewService;
import com.donts.backend.capture.infrastructure.preview.CapturePreviewRunner;
import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class CapturePreviewRunnerTest {
  @Test
  void runsOneVirtualJobAndStopsItsBlockingWait() throws Exception {
    CapturePreviewService service = mock(CapturePreviewService.class);
    CountDownLatch entered = new CountDownLatch(1);
    CountDownLatch waiting = new CountDownLatch(1);
    CountDownLatch interrupted = new CountDownLatch(1);
    AtomicReference<Thread> executing = new AtomicReference<>();
    when(service.runOne())
        .thenAnswer(
            invocation -> {
              executing.set(Thread.currentThread());
              entered.countDown();
              try {
                waiting.await();
              } catch (InterruptedException _) {
                // 模拟依赖消费中断；停止标记仍应阻止下一次认领。
                interrupted.countDown();
              }
              return true;
            });
    CapturePreviewRunner runner = new CapturePreviewRunner(service);
    try {
      runner.start();
      assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
      assertThat(executing.get().isVirtual()).isTrue();
      runner.stop();
      assertThat(interrupted.await(5, TimeUnit.SECONDS)).isTrue();
      assertThat(executing.get().join(Duration.ofSeconds(5))).isTrue();
      verify(service).runOne();
    } finally {
      runner.stop();
      waiting.countDown();
    }
  }

  @Test
  void continuesSeriallyAfterAFailedJobWithoutDuplicatingTheWorker() throws Exception {
    CapturePreviewService service = mock(CapturePreviewService.class);
    CountDownLatch recovered = new CountDownLatch(1);
    AtomicInteger calls = new AtomicInteger();
    AtomicReference<Thread> first = new AtomicReference<>();
    when(service.runOne())
        .thenAnswer(
            invocation -> {
              if (calls.incrementAndGet() == 1) {
                first.set(Thread.currentThread());
                throw new IllegalStateException("temporary storage failure");
              }
              assertThat(Thread.currentThread()).isSameAs(first.get());
              recovered.countDown();
              return false;
            });
    CapturePreviewRunner runner = new CapturePreviewRunner(service);
    try {
      runner.start();
      runner.start();
      assertThat(recovered.await(5, TimeUnit.SECONDS)).isTrue();
      assertThat(first.get().isVirtual()).isTrue();
      runner.stop();
      assertThat(first.get().join(Duration.ofSeconds(5))).isTrue();
    } finally {
      runner.stop();
    }
  }
}
