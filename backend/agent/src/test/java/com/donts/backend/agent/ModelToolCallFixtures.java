package com.donts.backend.agent;

import com.donts.backend.agent.application.content.ModelToolCalls;
import com.donts.backend.agent.application.content.dto.ModelToolCall;
import com.donts.backend.agent.application.content.port.ModelToolCallStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import java.util.*;
import java.util.function.Supplier;

final class ModelToolCallFixtures {
  static ModelToolCalls memory() {
    Map<String, ModelToolCall> rows = new HashMap<>();
    ModelToolCallStore store =
        new ModelToolCallStore() {
          private String key(RunLease l, String call) {
            return l.ownerId() + ":" + l.taskId() + ":" + l.goalRevision() + ":" + call;
          }

          @Override
          public void insert(RunLease l, String call, ModelToolCall value) {
            rows.putIfAbsent(key(l, call), value);
          }

          @Override
          public Optional<ModelToolCall> find(RunLease l, String call) {
            return Optional.ofNullable(rows.get(key(l, call)));
          }
        };
    TaskFence fence =
        new TaskFence() {
          @Override
          public <T> T fenced(RunLease l, Supplier<T> work) {
            return work.get();
          }

          @Override
          public void assertActive(RunLease l) {}
        };
    return new ModelToolCalls(store, fence);
  }
}
