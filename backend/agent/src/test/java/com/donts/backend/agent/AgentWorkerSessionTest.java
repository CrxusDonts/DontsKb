package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.donts.backend.agent.application.execution.LoopProgressGuard;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.execution.TaskRunner;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.port.DocumentWorkflowRunner;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.StreamDeltaBatch;
import com.donts.backend.agent.application.task.port.AgentEngine;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.infrastructure.execution.task.AgentWorker;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;

class AgentWorkerSessionTest {
  private static AgentWorker worker(
      TaskStore tasks,
      TaskBudgetStore budgets,
      TaskStreamStore streams,
      TaskDelivery delivery,
      AgentEngine engine,
      ExecutionIdentity identity) {
    @SuppressWarnings("unchecked")
    ObjectProvider<DocumentWorkflowRunner> workflows = mock(ObjectProvider.class);
    TaskRunner runner =
        new TaskRunner(tasks, delivery, engine, workflows, identity, new LoopProgressGuard());
    return new AgentWorker(tasks, budgets, streams, runner, identity, null, null);
  }

  private static RunLease lease() {
    return RunLease.builder()
        .runId("run-1")
        .taskId("task-1")
        .conversationId("conv-1")
        .ownerId("owner")
        .sessionDigest("digest")
        .fencing(1)
        .goalRevision(1)
        .build();
  }

  private static RunInput runInput(RunLease lease) {
    return RunInput.builder()
        .lease(lease)
        .goal("测试目标")
        .policy(CurrentEngineFixtures.policy(lease))
        .capabilities(CurrentEngineFixtures.snapshot(lease, false, false))
        .build();
  }

  private static void invokeExecute(AgentWorker worker, RunLease lease) throws Exception {
    var execute = AgentWorker.class.getDeclaredMethod("execute", RunLease.class);
    execute.setAccessible(true);
    execute.invoke(worker, lease);
  }

  @Test
  void deviceRevokedAtRequestBoundaryKeepsSessionRevokedBlocker() throws Exception {
    var tasks = mock(TaskStore.class);
    var budgets = mock(TaskBudgetStore.class);
    var streams = mock(TaskStreamStore.class);
    var delivery = mock(TaskDelivery.class);
    var engine = mock(AgentEngine.class);
    var identity = mock(ExecutionIdentity.class);
    var lease = lease();
    when(tasks.loadRunInput(lease)).thenReturn(runInput(lease));
    when(delivery.ensureRequirements(any())).thenReturn(List.of());
    when(engine.execute(any(), any(), any(), any()))
        .thenThrow(new BusinessException(ErrorCode.UNAUTHENTICATED));
    when(identity.isActive(new ExecutionIdentity.SessionReference("owner", "digest")))
        .thenReturn(false);
    var worker = worker(tasks, budgets, streams, delivery, engine, identity);
    invokeExecute(worker, lease);
    verify(tasks).finish(eq(lease), any(), eq("session_revoked"));
  }

  @Test
  void socketTimeoutOutsideTheModelTransportKeepsGenericClassificationAndSafeLogs()
      throws Exception {
    var tasks = mock(TaskStore.class);
    var budgets = mock(TaskBudgetStore.class);
    var streams = mock(TaskStreamStore.class);
    var delivery = mock(TaskDelivery.class);
    var engine = mock(AgentEngine.class);
    var identity = mock(ExecutionIdentity.class);
    var lease = lease();
    when(tasks.loadRunInput(lease)).thenReturn(runInput(lease));
    when(delivery.ensureRequirements(any())).thenReturn(List.of());
    when(engine.execute(any(), any(), any(), any()))
        .thenThrow(
            new IllegalStateException(
                "private model response",
                new java.net.SocketTimeoutException("private provider URL")));
    when(identity.isActive(any())).thenReturn(true);
    var worker = worker(tasks, budgets, streams, delivery, engine, identity);
    Logger logger = (Logger) LoggerFactory.getLogger(TaskRunner.class);
    var logs = new ListAppender<ILoggingEvent>();
    logs.start();
    logger.addAppender(logs);
    try {
      invokeExecute(worker, lease);
    } finally {
      logger.detachAppender(logs);
      logs.stop();
    }
    verify(tasks).finish(eq(lease), any(), eq("model_execution_failed"));
    assertThat(logs.list)
        .singleElement()
        .satisfies(
            event -> {
              assertThat(event.getFormattedMessage())
                  .contains(
                      "task-1",
                      "run-1",
                      "model_execution_failed",
                      "IllegalStateException",
                      "SocketTimeoutException")
                  .doesNotContain("private model response", "private provider URL", "digest");
              assertThat(event.getThrowableProxy()).isNull();
            });
  }

  @ParameterizedTest
  @CsvSource({
    "REQUEST_TIMEOUT, model_request_timeout",
    "MAX_TOKENS, model_output_limit",
    "RECOVERY_NO_PROGRESS, no_progress_stopped",
    "MALFORMED_FUNCTION_CALL, model_output_incomplete",
    "UNEXPECTED_TOOL_CALL, model_output_incomplete"
  })
  void incompleteModelOutputKeepsSpecificBlockerThroughFrameworkWrapping(
      IncompleteModelOutputException.Reason reason, String blocker) throws Exception {
    var tasks = mock(TaskStore.class);
    var budgets = mock(TaskBudgetStore.class);
    var streams = mock(TaskStreamStore.class);
    var delivery = mock(TaskDelivery.class);
    var engine = mock(AgentEngine.class);
    var identity = mock(ExecutionIdentity.class);
    var lease = lease();
    when(tasks.loadRunInput(lease)).thenReturn(runInput(lease));
    when(delivery.ensureRequirements(any())).thenReturn(List.of());
    when(identity.isActive(any())).thenReturn(true);
    var cause = new IncompleteModelOutputException(reason);
    when(engine.execute(any(), any(), any(), any()))
        .thenThrow(new IllegalStateException("framework", cause));
    invokeExecute(worker(tasks, budgets, streams, delivery, engine, identity), lease);
    verify(tasks).finish(eq(lease), any(), eq(blocker));
  }

  @Test
  void sessionLookupFailureDoesNotSuppressOriginalExecutionFailure() throws Exception {
    var tasks = mock(TaskStore.class);
    var budgets = mock(TaskBudgetStore.class);
    var streams = mock(TaskStreamStore.class);
    var delivery = mock(TaskDelivery.class);
    var engine = mock(AgentEngine.class);
    var identity = mock(ExecutionIdentity.class);
    var lease = lease();
    when(tasks.loadRunInput(lease)).thenReturn(runInput(lease));
    when(delivery.ensureRequirements(any())).thenReturn(List.of());
    when(engine.execute(any(), any(), any(), any())).thenThrow(new IllegalStateException("model"));
    when(identity.isActive(any())).thenThrow(new IllegalStateException("identity unavailable"));
    var worker = worker(tasks, budgets, streams, delivery, engine, identity);
    invokeExecute(worker, lease);
    verify(tasks).finish(eq(lease), any(), eq("model_execution_failed"));
  }

  @Test
  void commitsBatchedTailBeforeFinishing() throws Exception {
    var tasks = mock(TaskStore.class);
    var budgets = mock(TaskBudgetStore.class);
    var streams = mock(TaskStreamStore.class);
    var delivery = mock(TaskDelivery.class);
    var engine = mock(AgentEngine.class);
    var identity = mock(ExecutionIdentity.class);
    var lease = lease();
    when(tasks.loadRunInput(lease)).thenReturn(runInput(lease));
    when(delivery.ensureRequirements(any())).thenReturn(List.of());
    when(delivery.assess(any(), any()))
        .thenReturn(
            new DeliveryAssessment(DeliveryVerdict.COMPLETE, List.of(), "done", null, null));
    when(identity.isActive(any())).thenReturn(true);
    when(engine.execute(any(), any(), any(), any()))
        .thenAnswer(
            call -> {
              StreamSink sink = call.getArgument(1);
              for (int i = 0; i < 100; i++) {
                sink.accept("x");
              }
              return new EngineRunResult.Completed("done", List.of());
            });
    var worker = worker(tasks, budgets, streams, delivery, engine, identity);
    invokeExecute(worker, lease);
    var order = inOrder(streams, tasks);
    order.verify(streams).appendDeltas(eq(lease), any());
    order.verify(tasks).finish(eq(lease), any(DeliveryAssessment.class), isNull());
    verify(streams, never()).delta(any(), anyString());
  }

  @Test
  void failedBatchKeepsItsSpecificBlocker() throws Exception {
    var tasks = mock(TaskStore.class);
    var budgets = mock(TaskBudgetStore.class);
    var streams = mock(TaskStreamStore.class);
    var delivery = mock(TaskDelivery.class);
    var engine = mock(AgentEngine.class);
    var identity = mock(ExecutionIdentity.class);
    var lease = lease();
    when(tasks.loadRunInput(lease)).thenReturn(runInput(lease));
    when(delivery.ensureRequirements(any())).thenReturn(List.of());
    when(identity.isActive(any())).thenReturn(true);
    doThrow(new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE))
        .when(streams)
        .appendDeltas(eq(lease), any());
    when(engine.execute(any(), any(), any(), any()))
        .thenAnswer(
            call -> {
              StreamSink sink = call.getArgument(1);
              sink.accept("超过消息上限");
              return new EngineRunResult.Completed("done", List.of());
            });
    var worker = worker(tasks, budgets, streams, delivery, engine, identity);
    invokeExecute(worker, lease);
    verify(tasks).finish(eq(lease), any(), eq("payload_too_large"));
  }

  @Test
  void failureDiscardsOnlyTheUnsubmittedTail() throws Exception {
    var tasks = mock(TaskStore.class);
    var budgets = mock(TaskBudgetStore.class);
    var streams = mock(TaskStreamStore.class);
    var delivery = mock(TaskDelivery.class);
    var engine = mock(AgentEngine.class);
    var identity = mock(ExecutionIdentity.class);
    var lease = lease();
    when(tasks.loadRunInput(lease)).thenReturn(runInput(lease));
    when(delivery.ensureRequirements(any())).thenReturn(List.of());
    when(identity.isActive(any())).thenReturn(true);
    var firstBatchEntered = new java.util.concurrent.CountDownLatch(1);
    doAnswer(
            invocation -> {
              firstBatchEntered.countDown();
              return null;
            })
        .when(streams)
        .appendDeltas(eq(lease), any());
    when(engine.execute(any(), any(), any(), any()))
        .thenAnswer(
            call -> {
              StreamSink sink = call.getArgument(1);
              sink.accept("a".repeat(4096));
              org.assertj.core.api.Assertions.assertThat(
                      firstBatchEntered.await(2, java.util.concurrent.TimeUnit.SECONDS))
                  .isTrue();
              sink.accept("unsent tail");
              throw new IllegalStateException("stopped");
            });
    var worker = worker(tasks, budgets, streams, delivery, engine, identity);
    invokeExecute(worker, lease);
    var capture = org.mockito.ArgumentCaptor.forClass(StreamDeltaBatch.class);
    verify(streams).appendDeltas(eq(lease), capture.capture());
    org.assertj.core.api.Assertions.assertThat(capture.getValue().parts().getFirst().text())
        .isEqualTo("a".repeat(4096));
    verify(tasks).finish(eq(lease), any(), eq("model_execution_failed"));
  }
}
