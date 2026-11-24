package com.donts.backend.agent.infrastructure.execution.task;

import com.donts.backend.agent.application.task.dto.DeltaPart;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.StreamDeltaBatch;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.infrastructure.engine.stream.StreamDeltaBuffer;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.dao.DataAccessException;

/** 单次运行独享的有序流式输出缓冲，以重试稳定的批次标识持久化增量片段。 */
final class BatchedStream implements StreamSink, AutoCloseable {
  /** 有界的本次运行流缓冲。 */
  private final StreamDeltaBuffer buffer;

  BatchedStream(TaskStreamStore streams, RunLease lease) {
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
                streams.appendDeltas(lease, batch);
              } catch (DataAccessException retryable) {
                streams.appendDeltas(lease, batch);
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
