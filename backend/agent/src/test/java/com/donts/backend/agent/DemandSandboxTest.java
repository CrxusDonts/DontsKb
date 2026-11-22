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

  @Test
  void sameFacadeUsesReplacementAfterConfirmedRecovery() throws Exception {
    var oldSession = mock(E2bRunSession.class);
    var newSession = mock(E2bRunSession.class);
    var oldSandbox = mock(FencedSandbox.class);
    var newSandbox = mock(FencedSandbox.class);
    when(oldSession.sandbox()).thenReturn(oldSandbox);
    when(oldSandbox.hasRenewalFailure()).thenReturn(true);
    when(newSession.sandbox()).thenReturn(newSandbox);
    var dispatches = new AtomicInteger();
    var recoveries = new AtomicInteger();
    var demand =
        new DemandSandbox(() -> dispatches.getAndIncrement() == 0 ? oldSession : newSession);
    demand.configureRecovery(session -> recoveries.incrementAndGet());
    demand.uploadFile("first", new byte[] {1});
    doThrow(new com.donts.backend.agent.application.sandbox.dto.SandboxFailure("sandbox_deadline"))
        .when(oldSandbox)
        .throwIfFailed();
    demand.uploadFile("second", new byte[] {2});
    assertThat(recoveries.get()).isEqualTo(1);
    verify(newSandbox).uploadFile("second", new byte[] {2});
    verify(oldSandbox, never()).uploadFile("second", new byte[] {2});
    demand.close();
  }

  @Test
  void recoveryWaitsForEarlierFacadeOperationToFinish() throws Exception {
    var oldSession = mock(E2bRunSession.class);
    var newSession = mock(E2bRunSession.class);
    var oldSandbox = mock(FencedSandbox.class);
    when(oldSession.sandbox()).thenReturn(oldSandbox);
    when(oldSandbox.hasRenewalFailure()).thenReturn(true);
    when(newSession.sandbox()).thenReturn(mock(FencedSandbox.class));
    var calls = new AtomicInteger();
    var recovered = new java.util.concurrent.CountDownLatch(1);
    var entered = new java.util.concurrent.CountDownLatch(1);
    var release = new java.util.concurrent.CountDownLatch(1);
    var demand = new DemandSandbox(() -> calls.getAndIncrement() == 0 ? oldSession : newSession);
    demand.configureRecovery(session -> recovered.countDown());
    doAnswer(
            call -> {
              entered.countDown();
              release.await();
              return null;
            })
        .when(oldSandbox)
        .uploadFile("first", new byte[] {1});
    try (var pool = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
      var first =
          pool.submit(
              () -> {
                demand.uploadFile("first", new byte[] {1});
                return null;
              });
      assertThat(entered.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      doThrow(
              new com.donts.backend.agent.application.sandbox.dto.SandboxFailure(
                  "sandbox_deadline"))
          .when(oldSandbox)
          .throwIfFailed();
      var second =
          pool.submit(
              () -> {
                demand.uploadFile("second", new byte[] {2});
                return null;
              });
      boolean early = recovered.await(200, java.util.concurrent.TimeUnit.MILLISECONDS);
      release.countDown();
      first.get(5, java.util.concurrent.TimeUnit.SECONDS);
      second.get(5, java.util.concurrent.TimeUnit.SECONDS);
      assertThat(early).isFalse();
    } finally {
      release.countDown();
      demand.close();
    }
  }

  @Test
  void modelBoundaryRecoversAnIdleExpiredSessionBeforeNextRequest() throws Exception {
    var oldSession = mock(E2bRunSession.class);
    var newSession = mock(E2bRunSession.class);
    var oldSandbox = mock(FencedSandbox.class);
    var newSandbox = mock(FencedSandbox.class);
    when(oldSession.sandbox()).thenReturn(oldSandbox);
    when(oldSandbox.hasRenewalFailure()).thenReturn(true);
    when(newSession.sandbox()).thenReturn(newSandbox);
    var calls = new AtomicInteger();
    var demand = new DemandSandbox(() -> calls.getAndIncrement() == 0 ? oldSession : newSession);
    demand.configureRecovery(session -> {});
    demand.uploadFile("first", new byte[] {1});
    doThrow(new com.donts.backend.agent.application.sandbox.dto.SandboxFailure("sandbox_deadline"))
        .when(oldSandbox)
        .throwIfFailed();
    assertThatCode(demand::throwIfFailed).doesNotThrowAnyException();
    assertThat(demand.current()).contains(newSession);
    demand.close();
  }

  @Test
  void waitingFacadeOperationRespondsToCancellationBeforeRemoteOperationCompletes()
      throws Exception {
    var session = mock(E2bRunSession.class);
    var sandbox = mock(FencedSandbox.class);
    when(session.sandbox()).thenReturn(sandbox);
    var entered = new java.util.concurrent.CountDownLatch(1);
    var release = new java.util.concurrent.CountDownLatch(1);
    var cancelled = new java.util.concurrent.CountDownLatch(1);
    var observed = new java.util.concurrent.atomic.AtomicReference<Throwable>();
    doAnswer(
            call -> {
              entered.countDown();
              release.await();
              return null;
            })
        .when(sandbox)
        .uploadFile("first", new byte[] {1});
    var demand = new DemandSandbox(() -> session);
    try (var pool = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
      var first =
          pool.submit(
              () -> {
                demand.uploadFile("first", new byte[] {1});
                return null;
              });
      assertThat(entered.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      var waiting =
          Thread.ofVirtual()
              .start(
                  () -> {
                    try {
                      demand.downloadFile("second");
                    } catch (Exception expected) {
                      observed.set(expected);
                      cancelled.countDown();
                    }
                  });
      waiting.interrupt();
      boolean exited = cancelled.await(2, java.util.concurrent.TimeUnit.SECONDS);
      var secondObserved = new java.util.concurrent.atomic.AtomicReference<Throwable>();
      var secondDone = new java.util.concurrent.CountDownLatch(1);
      var second =
          Thread.ofVirtual()
              .start(
                  () -> {
                    try {
                      demand.downloadFile("third");
                    } catch (Exception expected) {
                      secondObserved.set(expected);
                      secondDone.countDown();
                    }
                  });
      second.interrupt();
      boolean secondExited = secondDone.await(2, java.util.concurrent.TimeUnit.SECONDS);
      release.countDown();
      first.get(5, java.util.concurrent.TimeUnit.SECONDS);
      assertThat(exited).isTrue();
      assertThat(secondExited).isTrue();
      waiting.join();
      second.join();
      assertThat(secondObserved.get()).isSameAs(observed.get());
      assertThatThrownBy(demand::throwIfFailed).isSameAs(observed.get());
    } finally {
      release.countDown();
      demand.close();
    }
  }

  @Test
  void unrelatedDeadlineIsNotTreatedAsRenewalFailure() throws Exception {
    var session = mock(E2bRunSession.class);
    var sandbox = mock(FencedSandbox.class);
    when(session.sandbox()).thenReturn(sandbox);
    var failure =
        new com.donts.backend.agent.application.sandbox.dto.SandboxFailure("sandbox_deadline");
    var recoveries = new AtomicInteger();
    var demand = new DemandSandbox(() -> session);
    demand.configureRecovery(ignored -> recoveries.incrementAndGet());
    demand.uploadFile("first", new byte[] {1});
    doThrow(failure).when(sandbox).throwIfFailed();
    assertThatThrownBy(demand::throwIfFailed).isSameAs(failure);
    assertThat(recoveries).hasValue(0);
    demand.close();
  }

  @Test
  void directSessionInterruptedBeforeDispatchLatchesOriginalCancellation() {
    var demand = new DemandSandbox(() -> mock(E2bRunSession.class));
    Throwable original;
    try {
      Thread.currentThread().interrupt();
      original = catchThrowable(demand::session);
    } finally {
      Thread.interrupted();
    }
    assertThat(original).isInstanceOf(java.util.concurrent.CancellationException.class);
    assertThatThrownBy(demand::throwIfFailed).isSameAs(original);
    demand.close();
  }

  @Test
  void closeDoesNotWaitForSlowFactoryAndCleansUpLateCreatedSession() throws Exception {
    var started = new java.util.concurrent.CountDownLatch(1);
    var release = new java.util.concurrent.CountDownLatch(1);
    var closed = new java.util.concurrent.CountDownLatch(1);
    var lateSession = mock(E2bRunSession.class);
    doAnswer(
            ignored -> {
              closed.countDown();
              return null;
            })
        .when(lateSession)
        .close();
    var demand =
        new DemandSandbox(
            () -> {
              started.countDown();
              try {
                if (!release.await(5, java.util.concurrent.TimeUnit.SECONDS)) {
                  throw new IllegalStateException("timed out waiting for close");
                }
              } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(interrupted);
              }
              return lateSession;
            });
    try (var executor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
      var pending =
          executor.submit(
              () -> {
                try {
                  demand.session();
                  return null;
                } catch (Throwable failure) {
                  return failure;
                }
              });
      assertThat(started.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      demand.close();
      assertThat(demand.isRunning()).isFalse();
      assertThat(demand.current()).isEmpty();
      release.countDown();
      Throwable failure = pending.get(5, java.util.concurrent.TimeUnit.SECONDS);
      assertThat(failure).isInstanceOf(java.util.concurrent.CancellationException.class);
      assertThat(closed.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      verify(lateSession, times(1)).close();
      assertThat(demand.current()).isEmpty();
    } finally {
      release.countDown();
      demand.close();
    }
  }

  @Test
  void skillAccessWithoutActiveSessionRecordsNameWithoutCreatingRemoteSandbox() {
    var factoryCalls = new AtomicInteger();
    var activationCalls = new AtomicInteger();
    var demand =
        new DemandSandbox(
            () -> {
              factoryCalls.incrementAndGet();
              return mock(E2bRunSession.class);
            });
    demand.configureSkillActivation((session, name) -> activationCalls.incrementAndGet());

    demand.notifySkillAccessed("data-analysis-chart");
    demand.notifySkillAccessed("technical-writing");
    demand.notifySkillAccessed("  ");
    demand.notifySkillAccessed(null);

    assertThat(demand.activatedSkillNames())
        .containsExactlyInAnyOrder("data-analysis-chart", "technical-writing");
    assertThat(factoryCalls.get()).isZero();
    assertThat(activationCalls.get()).isZero();
    assertThat(demand.current()).isEmpty();
    demand.close();
  }

  @Test
  void skillAccessWithLiveSessionInvokesHandlerUnderIoGateAndIgnoresConcurrentFailure()
      throws Exception {
    var session = mock(E2bRunSession.class);
    var sandbox = mock(FencedSandbox.class);
    when(session.sandbox()).thenReturn(sandbox);
    var activated = new java.util.ArrayList<String>();
    var demand = new DemandSandbox(() -> session);
    demand.configureSkillActivation(
        (activeSession, skillName) -> {
          assertThat(activeSession).isSameAs(session);
          if ("failing-skill".equals(skillName)) {
            throw new IllegalStateException("concurrent close");
          }
          activated.add(skillName);
        });

    demand.materialize();
    demand.notifySkillAccessed("data-analysis-chart");
    assertThatCode(() -> demand.notifySkillAccessed("failing-skill")).doesNotThrowAnyException();

    assertThat(activated).containsExactly("data-analysis-chart");
    assertThat(demand.activatedSkillNames())
        .containsExactlyInAnyOrder("data-analysis-chart", "failing-skill");

    demand.close();
    demand.notifySkillAccessed("after-close-skill");
    assertThat(activated).containsExactly("data-analysis-chart");
  }

  @Test
  void concurrentSkillAccessDuringSessionCreationIsActivatedOnceSessionIsPublished()
      throws Exception {
    var session = mock(E2bRunSession.class);
    var sandbox = mock(FencedSandbox.class);
    when(session.sandbox()).thenReturn(sandbox);
    var enteredFactory = new java.util.concurrent.CountDownLatch(1);
    var releaseFactory = new java.util.concurrent.CountDownLatch(1);
    var activated = new java.util.concurrent.CopyOnWriteArrayList<String>();
    var demand =
        new DemandSandbox(
            () -> {
              enteredFactory.countDown();
              try {
                if (!releaseFactory.await(5, java.util.concurrent.TimeUnit.SECONDS)) {
                  throw new IllegalStateException("timed out");
                }
              } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(interrupted);
              }
              return session;
            });
    demand.configureSkillActivation(
        (activeSession, skillName) -> {
          assertThat(activeSession).isSameAs(session);
          activated.add(skillName);
        });

    try (var executor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
      var opening = executor.submit(() -> demand.session());
      assertThat(enteredFactory.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      // 在 factory.get() 尚未发布 session 之前触发访问，不会在 session==null 时丢掉挂载
      demand.notifySkillAccessed("concurrent-skill");
      assertThat(activated).isEmpty();
      releaseFactory.countDown();
      assertThat(opening.get(5, java.util.concurrent.TimeUnit.SECONDS)).isSameAs(session);
      assertThat(activated).containsExactly("concurrent-skill");
    } finally {
      releaseFactory.countDown();
      demand.close();
    }
  }
}
