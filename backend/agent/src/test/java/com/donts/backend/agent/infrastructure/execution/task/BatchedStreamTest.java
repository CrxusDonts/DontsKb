package com.donts.backend.agent.infrastructure.execution.task;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.StreamDeltaBatch;
import com.donts.backend.agent.application.task.port.TaskExecutionStore;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DataAccessResourceFailureException;

class BatchedStreamTest {
  @Test
  void ambiguousStorageFailureRetriesTheExactSameBatch() {
    TaskExecutionStore tasks = mock(TaskExecutionStore.class);
    ExecutionLease lease =
        ExecutionLease.builder().ownerId("owner").taskId("task").runId("run").build();
    doThrow(new DataAccessResourceFailureException("connection lost"))
        .doNothing()
        .when(tasks)
        .appendDeltas(eq(lease), any());
    try (BatchedStream stream = new BatchedStream(tasks, lease)) {
      stream.accept("已收到");
    }
    ArgumentCaptor<StreamDeltaBatch> batches = ArgumentCaptor.forClass(StreamDeltaBatch.class);
    verify(tasks, times(2)).appendDeltas(eq(lease), batches.capture());
    assertThat(batches.getAllValues().getFirst()).isEqualTo(batches.getAllValues().getLast());
  }
}
