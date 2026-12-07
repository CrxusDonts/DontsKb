package com.donts.backend.agent.infrastructure.execution.task;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.execution.LoopProgressGuard;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.execution.TaskRunner;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.port.DocumentWorkflowRunner;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyAccess;
import com.donts.backend.agent.application.task.port.AgentEngine;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.task.MybatisTaskBudgetStore;
import com.donts.backend.agent.infrastructure.persistence.task.TaskBudgetMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskStreamMapper;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class AgentWorkerCancelSignalTest {
  @Test
  void keeperPollsReadOnlyBudgetWithoutForUpdate() throws Exception {
    TaskStore tasks = mock(TaskStore.class);
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);
    when(tasks.heartbeat(any())).thenReturn(true);
    RunLease lease =
        RunLease.builder()
            .ownerId("owner-1")
            .conversationId("conv-1")
            .taskId("task-1")
            .runId("run-1")
            .sessionDigest("sess-1")
            .fencing(1L)
            .goalRevision(1L)
            .build();
    CountDownLatch polled = new CountDownLatch(1);
    when(budgets.remainingReadOnly(lease))
        .thenAnswer(
            inv -> {
              polled.countDown();
              return new ExecutionBudgetRemaining(60_000L, 10);
            });
    try (AgentLeaseKeeper keeper = new AgentLeaseKeeper(tasks, budgets, identity);
        AutoCloseable active = keeper.start(lease, reason -> {})) {
      assertThat(polled.await(2, TimeUnit.SECONDS)).isTrue();
    }
    verify(budgets, never()).remaining(any());

    // 同时验证 MybatisTaskBudgetStore.remainingReadOnly 不触发悲观锁 fence.assertActive。
    TaskBudgetMapper budgetMapper = mock(TaskBudgetMapper.class);
    TaskMapper taskMapper = mock(TaskMapper.class);
    TaskFence fence = mock(TaskFence.class);
    when(taskMapper.fenceStatusReadOnly("owner-1", "task-1", "run-1", 1L, 1L))
        .thenReturn("running");
    when(budgetMapper.remaining("owner-1", "task-1", 300_000L, 12))
        .thenReturn(new ExecutionBudgetRemaining(45_000L, 8));
    MybatisTaskBudgetStore store =
        new MybatisTaskBudgetStore(
            budgetMapper,
            taskMapper,
            mock(TaskStreamMapper.class),
            mock(ExecutionPolicyAccess.class),
            fence,
            mock(ConversationEvents.class),
            null,
            null,
            null);
    ExecutionBudgetRemaining remaining = store.remainingReadOnly(lease);
    assertThat(remaining.activeMillis()).isEqualTo(45_000L);
    verifyNoInteractions(fence);
    verify(taskMapper, never()).fenceStatus(any(), eq(1L));
  }

  @Test
  void runControlKeepRunningIsPureMemoryAndCancelSignalEmitsOnStop() throws Exception {
    TaskStore tasks = mock(TaskStore.class);
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    TaskStreamStore streams = mock(TaskStreamStore.class);
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);
    RunLease lease =
        RunLease.builder()
            .ownerId("owner-1")
            .conversationId("conv-1")
            .taskId("task-2")
            .runId("run-2")
            .sessionDigest("sess-2")
            .fencing(1L)
            .goalRevision(1L)
            .build();
    when(tasks.claim()).thenReturn(Optional.of(lease), Optional.empty());
    when(tasks.loadRunInput(lease))
        .thenReturn(RunInput.builder().lease(lease).goal("goal").build());

    AgentLeaseKeeper keeper = mock(AgentLeaseKeeper.class);
    AtomicReference<java.util.function.Consumer<String>> stopCallback = new AtomicReference<>();
    when(keeper.start(eq(lease), any()))
        .thenAnswer(
            inv -> {
              stopCallback.set(inv.getArgument(1));
              return (AutoCloseable) () -> {};
            });

    CountDownLatch checkedPureMemory = new CountDownLatch(1);
    CountDownLatch signalCompleted = new CountDownLatch(1);
    CountDownLatch recordedAfterCancel = new CountDownLatch(1);
    AtomicBoolean keepRunningAfterCancel = new AtomicBoolean(true);

    AgentEngine engine =
        (input, stream, control, deliveryCheck) -> {
          for (int i = 0; i < 100; i++) {
            assertThat(control.keepRunning()).isTrue();
          }
          control.cancelSignal().doOnTerminate(signalCompleted::countDown).subscribe();
          checkedPureMemory.countDown();
          try {
            assertThat(signalCompleted.await(2, TimeUnit.SECONDS)).isTrue();
          } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
          }
          keepRunningAfterCancel.set(control.keepRunning());
          recordedAfterCancel.countDown();
          return new EngineRunResult.Completed("done", List.of());
        };

    TaskDelivery delivery = mock(TaskDelivery.class);
    when(delivery.ensureRequirements(any())).thenReturn(List.of());
    @SuppressWarnings("unchecked")
    ObjectProvider<DocumentWorkflowRunner> workflows = mock(ObjectProvider.class);
    TaskRunner runner =
        new TaskRunner(tasks, delivery, engine, workflows, identity, new LoopProgressGuard());
    @SuppressWarnings("unchecked")
    ObjectProvider<AgentLeaseKeeper> keeperProvider = mock(ObjectProvider.class);
    when(keeperProvider.getIfAvailable()).thenReturn(keeper);

    AgentWorker worker =
        new AgentWorker(tasks, budgets, streams, runner, identity, null, keeperProvider);
    worker.start();
    try {
      assertThat(checkedPureMemory.await(3, TimeUnit.SECONDS)).isTrue();
      // 100 次 keepRunning() 必须是纯内存判断，零预算表与身份查询。
      verifyNoInteractions(budgets);
      verify(identity, never()).isActive(any());

      // 触发守护通道取消回调后，cancelSignal 立即完成且 keepRunning 立刻变为 false。
      stopCallback.get().accept("execution_stopped");
      assertThat(signalCompleted.await(2, TimeUnit.SECONDS)).isTrue();
      assertThat(recordedAfterCancel.await(2, TimeUnit.SECONDS)).isTrue();
      assertThat(keepRunningAfterCancel.get()).isFalse();
    } finally {
      worker.stop();
    }
  }
}
