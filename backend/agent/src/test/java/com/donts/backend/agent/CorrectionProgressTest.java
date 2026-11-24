package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.task.CorrectionProgress;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.policy.port.CorrectionProgressStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class CorrectionProgressTest {
  @Test
  void threeEqualDiagnosticsPauseAcrossRunsAndChangedSourceResets() {
    class Store implements CorrectionProgressStore {
      Map<String, String> previous = new HashMap<>();
      Map<String, Integer> counts = new HashMap<>();
      Map<String, Integer> attempts = new HashMap<>();

      @Override
      public int observe(
          RunLease lease,
          String kind,
          String id,
          String source,
          String diagnostic,
          String attempt) {
        String key = lease.taskId() + ":" + lease.goalRevision() + ":" + kind + ":" + id;
        String fingerprint = source + diagnostic;
        if (attempts.containsKey(key + attempt)) return attempts.get(key + attempt);
        int count = fingerprint.equals(previous.put(key, fingerprint)) ? counts.get(key) + 1 : 1;
        counts.put(key, count);
        attempts.put(key + attempt, count);
        return count;
      }
    }
    TaskFence fence =
        new TaskFence() {
          @Override
          public <T> T fenced(RunLease lease, Supplier<T> work) {
            return work.get();
          }

          @Override
          public void assertActive(RunLease lease) {}
        };
    var progress = new CorrectionProgress(new Store(), fence);
    var lease = RunLease.builder().taskId("task").goalRevision(1).runId("one").build();
    assertThat(
            progress.observe(
                lease, "document", "candidate", "a".repeat(64), "b".repeat(64), "version-1"))
        .isFalse();
    var resumed = lease.toBuilder().runId("two").build();
    assertThat(
            progress.observe(
                resumed, "document", "candidate", "a".repeat(64), "b".repeat(64), "version-1"))
        .isFalse();
    assertThat(
            progress.observe(
                resumed, "document", "candidate", "a".repeat(64), "b".repeat(64), "version-2"))
        .isFalse();
    assertThat(
            progress.observe(
                resumed, "document", "candidate", "a".repeat(64), "b".repeat(64), "version-3"))
        .isTrue();
    assertThat(
            progress.observe(
                resumed, "document", "candidate", "c".repeat(64), "b".repeat(64), "version-4"))
        .isFalse();
    assertThatThrownBy(
            () ->
                progress.observe(
                    resumed, "document", "candidate", "invalid", "b".repeat(64), "version-5"))
        .isInstanceOf(IllegalArgumentException.class);
  }
}
