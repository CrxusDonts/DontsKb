package com.donts.backend.agent.infrastructure.execution.task;

import com.donts.backend.agent.application.task.dto.DeltaPart;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.StreamDeltaBatch;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskExecutionStore;
import com.donts.backend.agent.infrastructure.engine.stream.StreamDeltaBuffer;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.dao.DataAccessException;

/** Run-local ordered buffer with retry-stable batch identities. */
final class BatchedStream implements StreamSink, AutoCloseable {
  /** 有界的本次运行流缓冲。 */
  private final StreamDeltaBuffer buffer;

  BatchedStream(TaskExecutionStore tasks, ExecutionLease lease) {
    AtomicLong ordinal = new AtomicLong();
    buffer =
        new StreamDeltaBuffer(
            (kind, text) -> {
              StreamDeltaBatch batch =
                  new StreamDeltaBatch(
                      UUID.randomUUID().toString(),
                      ordinal.incrementAndGet(),
                      List.of(new DeltaPart(kind, text)));
              try {
                tasks.appendDeltas(lease, batch);
              } catch (DataAccessException retryable) {
                tasks.appendDeltas(lease, batch);
              }
            });
  }

  @Override
  public void accept(String text) {
    buffer.append("text", text);
  }

  @Override
  public void thinking(String text) {
    buffer.append("thinking", text);
  }

  @Override
  public void boundary() {
    buffer.flushBoundary();
  }

  void discard() {
    buffer.discard();
  }

  @Override
  public void close() {
    buffer.close();
  }
}
