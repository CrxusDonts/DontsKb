package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.infrastructure.sandbox.*;
import io.agentscope.harness.agent.sandbox.ExecResult;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

class DemandSandboxTest {
  @Test
  void heartbeatReadsDoNotWaitForSlowRemoteInitialization() throws Exception {
    var entered = new java.util.concurrent.CountDownLatch(1);
    var release = new java.util.concurrent.CountDownLatch(1);
    var session = mock(E2bRunSession.class);
    var demand =
        new DemandSandbox(
            () -> {
              entered.countDown();
              try {
                release.await();
              } catch (InterruptedException stopped) {
                throw new java.util.concurrent.CancellationException();
              }
              return session;
            });
    try (var threads = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
      var startup = threads.submit(demand::session);
      assertThat(entered.await(2, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      try {
        var heartbeat =
            threads.submit(
                () -> {
                  demand.throwIfFailed();
                  return demand.current();
                });
        assertThatCode(
                () ->
                    assertThat(heartbeat.get(200, java.util.concurrent.TimeUnit.MILLISECONDS))
                        .isEmpty())
            .doesNotThrowAnyException();
      } finally {
        release.countDown();
        startup.get(2, java.util.concurrent.TimeUnit.SECONDS);
        demand.close();
      }
    }
  }

  @Test
  void failedStartupIsLatchedAndNeverAutomaticallyRedispatched() {
    var calls = new AtomicInteger();
    var failure =
        new com.donts.backend.agent.application.sandbox.dto.SandboxFailure(
            "sandbox_start_unconfirmed");
    var demand =
        new DemandSandbox(
            () -> {
              calls.incrementAndGet();
              throw failure;
            });
    assertThatThrownBy(() -> demand.exec(null, "true", 10)).isSameAs(failure);
    assertThatThrownBy(() -> demand.exec(null, "true", 10)).isSameAs(failure);
    assertThatThrownBy(demand::throwIfFailed).isSameAs(failure);
    demand.close();
    assertThat(calls.get()).isEqualTo(1);
  }

  @Test
  void aCancelledUnusedEnvironmentCannotStartLater() {
    var calls = new AtomicInteger();
    var demand =
        new DemandSandbox(
            () -> {
              calls.incrementAndGet();
              return mock(E2bRunSession.class);
            });
    demand.close();
    assertThatThrownBy(demand::session)
        .isInstanceOf(java.util.concurrent.CancellationException.class);
    assertThat(calls.get()).isZero();
  }

  @Test
  void ordinaryAnswerFrameworkStateAndCancellationNeverCreateAnInstance() {
    var calls = new AtomicInteger();
    var session = mock(E2bRunSession.class);
    var fenced = mock(FencedSandbox.class);
    when(session.sandbox()).thenReturn(fenced);
    var demand =
        new DemandSandbox(
            () -> {
              calls.incrementAndGet();
              return session;
            });
    demand.start();
    demand.getState();
    demand.throwIfFailed();
    demand.close();
    assertThat(calls.get()).isZero();
    verifyNoInteractions(session, fenced);
  }

  @Test
  void firstRemoteOperationStartsOnceAndSubsequentOperationsShareTheSession() throws Exception {
    var calls = new AtomicInteger();
    var session = mock(E2bRunSession.class);
    var fenced = mock(FencedSandbox.class);
    when(session.sandbox()).thenReturn(fenced);
    when(fenced.exec(null, "true", 10)).thenReturn(new ExecResult(0, "ok", "", false));
    var demand =
        new DemandSandbox(
            () -> {
              calls.incrementAndGet();
              return session;
            });
    assertThat(calls.get()).isZero();
    demand.uploadFile("main.py", new byte[] {1});
    assertThat(demand.exec(null, "true", 10).stdout()).isEqualTo("ok");
    demand.close();
    demand.close();
    assertThat(calls.get()).isEqualTo(1);
    verify(session).close();
  }
}
