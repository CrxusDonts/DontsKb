package com.donts.backend.agent;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.AgentEngine;
import com.donts.backend.agent.application.task.port.TaskRunContext;
import com.donts.backend.agent.infrastructure.execution.task.AgentWorker;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import org.junit.jupiter.api.Test;

class AgentWorkerSessionTest {
  @Test
  void deviceRevokedAtRequestBoundaryKeepsSessionRevokedBlocker() throws Exception {
    var tasks = mock(TaskRunContext.class);
    var engine = mock(AgentEngine.class);
    var identity = mock(ExecutionIdentity.class);
    var lease = ExecutionLease.builder().ownerId("owner").sessionDigest("digest").build();
    when(engine.execute(eq(lease), any(), any()))
        .thenThrow(new BusinessException(ErrorCode.UNAUTHENTICATED));
    when(identity.isActive(new ExecutionIdentity.SessionReference("owner", "digest")))
        .thenReturn(false);
    var worker = new AgentWorker(tasks, engine, identity);
    var execute = AgentWorker.class.getDeclaredMethod("execute", ExecutionLease.class);
    execute.setAccessible(true);
    execute.invoke(worker, lease);
    verify(tasks).finish(lease, null, "session_revoked");
  }

  @Test
  void activeDeviceKeepsOrdinaryModelFailureClassification() throws Exception {
    var tasks = mock(TaskRunContext.class);
    var engine = mock(AgentEngine.class);
    var identity = mock(ExecutionIdentity.class);
    var lease = ExecutionLease.builder().ownerId("owner").sessionDigest("digest").build();
    when(engine.execute(eq(lease), any(), any())).thenThrow(new IllegalStateException("synthetic"));
    when(identity.isActive(any())).thenReturn(true);
    var worker = new AgentWorker(tasks, engine, identity);
    var execute = AgentWorker.class.getDeclaredMethod("execute", ExecutionLease.class);
    execute.setAccessible(true);
    execute.invoke(worker, lease);
    verify(tasks).finish(lease, null, "model_execution_failed");
  }

  @Test
  void sessionLookupFailureDoesNotSuppressOriginalExecutionFailure() throws Exception {
    var tasks = mock(TaskRunContext.class);
    var engine = mock(AgentEngine.class);
    var identity = mock(ExecutionIdentity.class);
    var lease = ExecutionLease.builder().ownerId("owner").sessionDigest("digest").build();
    when(engine.execute(eq(lease), any(), any())).thenThrow(new IllegalStateException("model"));
    when(identity.isActive(any())).thenThrow(new IllegalStateException("identity unavailable"));
    var worker = new AgentWorker(tasks, engine, identity);
    var execute = AgentWorker.class.getDeclaredMethod("execute", ExecutionLease.class);
    execute.setAccessible(true);
    execute.invoke(worker, lease);
    verify(tasks).finish(lease, null, "model_execution_failed");
  }

  @Test
  void commitsBatchedTailBeforeFinishing() throws Exception {
    var tasks = mock(TaskRunContext.class);
    var engine = mock(AgentEngine.class);
    var identity = mock(ExecutionIdentity.class);
    var lease = ExecutionLease.builder().ownerId("owner").sessionDigest("digest").build();
    when(identity.isActive(any())).thenReturn(true);
    when(engine.execute(eq(lease), any(), any()))
        .thenAnswer(
            call -> {
              @SuppressWarnings("unchecked")
              java.util.function.Consumer<String> sink = call.getArgument(1);
              for (int i = 0; i < 100; i++) sink.accept("x");
              return new com.donts.backend.agent.application.task.dto.AgentExecutionOutcome(
                  "done", true, null);
            });
    var worker = new AgentWorker(tasks, engine, identity);
    var execute = AgentWorker.class.getDeclaredMethod("execute", ExecutionLease.class);
    execute.setAccessible(true);
    execute.invoke(worker, lease);
    var order = inOrder(tasks);
    order.verify(tasks).appendDeltas(eq(lease), any());
    order
        .verify(tasks)
        .finish(
            eq(lease),
            any(com.donts.backend.agent.application.task.dto.AgentExecutionOutcome.class));
    verify(tasks, never()).delta(any(), anyString());
  }

  @Test
  void failedBatchKeepsItsSpecificBlocker() throws Exception {
    var tasks = mock(TaskRunContext.class);
    var engine = mock(AgentEngine.class);
    var identity = mock(ExecutionIdentity.class);
    var lease = ExecutionLease.builder().ownerId("owner").sessionDigest("digest").build();
    when(identity.isActive(any())).thenReturn(true);
    doThrow(new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE))
        .when(tasks)
        .appendDeltas(eq(lease), any());
    when(engine.execute(eq(lease), any(), any()))
        .thenAnswer(
            call -> {
              @SuppressWarnings("unchecked")
              java.util.function.Consumer<String> sink = call.getArgument(1);
              sink.accept("超过消息上限");
              return new com.donts.backend.agent.application.task.dto.AgentExecutionOutcome(
                  "done", true, null);
            });
    var worker = new AgentWorker(tasks, engine, identity);
    var execute = AgentWorker.class.getDeclaredMethod("execute", ExecutionLease.class);
    execute.setAccessible(true);
    execute.invoke(worker, lease);
    verify(tasks).finish(lease, null, "payload_too_large");
  }

  @Test
  void failureDiscardsOnlyTheUnsubmittedTail() throws Exception {
    var tasks = mock(TaskRunContext.class);
    var engine = mock(AgentEngine.class);
    var identity = mock(ExecutionIdentity.class);
    var lease = ExecutionLease.builder().ownerId("owner").sessionDigest("digest").build();
    when(identity.isActive(any())).thenReturn(true);
    var firstBatchEntered = new java.util.concurrent.CountDownLatch(1);
    doAnswer(
            invocation -> {
              firstBatchEntered.countDown();
              return null;
            })
        .when(tasks)
        .appendDeltas(eq(lease), any());
    when(engine.execute(eq(lease), any(), any()))
        .thenAnswer(
            call -> {
              @SuppressWarnings("unchecked")
              java.util.function.Consumer<String> sink = call.getArgument(1);
              sink.accept("a".repeat(4096));
              org.assertj.core.api.Assertions.assertThat(
                      firstBatchEntered.await(2, java.util.concurrent.TimeUnit.SECONDS))
                  .isTrue();
              sink.accept("unsent tail");
              throw new IllegalStateException("stopped");
            });
    var worker = new AgentWorker(tasks, engine, identity);
    var execute = AgentWorker.class.getDeclaredMethod("execute", ExecutionLease.class);
    execute.setAccessible(true);
    execute.invoke(worker, lease);
    var capture =
        org.mockito.ArgumentCaptor.forClass(
            com.donts.backend.agent.application.task.dto.StreamDeltaBatch.class);
    verify(tasks).appendDeltas(eq(lease), capture.capture());
    org.assertj.core.api.Assertions.assertThat(capture.getValue().parts().getFirst().text())
        .isEqualTo("a".repeat(4096));
    verify(tasks).finish(lease, null, "model_execution_failed");
  }
}
