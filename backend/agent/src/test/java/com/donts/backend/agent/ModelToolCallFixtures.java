package com.donts.backend.agent;

import com.donts.backend.agent.application.content.ModelToolCalls;
import com.donts.backend.agent.application.content.dto.ModelToolCall;
import com.donts.backend.agent.application.content.port.ModelToolCallStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import java.util.*;
import java.util.function.Supplier;

final class ModelToolCallFixtures {
  static ModelToolCalls memory() {
    Map<String, ModelToolCall> rows = new HashMap<>();
    ModelToolCallStore store =
        new ModelToolCallStore() {
          private String key(ExecutionLease l, String call) {
            return l.ownerId() + ":" + l.taskId() + ":" + l.goalRevision() + ":" + call;
          }

          public void insert(ExecutionLease l, String call, ModelToolCall value) {
            rows.putIfAbsent(key(l, call), value);
          }

          public Optional<ModelToolCall> find(ExecutionLease l, String call) {
            return Optional.ofNullable(rows.get(key(l, call)));
          }
        };
    TaskFence fence =
        new TaskFence() {
          public <T> T fenced(ExecutionLease l, Supplier<T> work) {
            return work.get();
          }
        };
    return new ModelToolCalls(store, fence);
  }
}
