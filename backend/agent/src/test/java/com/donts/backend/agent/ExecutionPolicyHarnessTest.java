package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import org.junit.jupiter.api.Test;

class ExecutionPolicyHarnessTest {
  @Test
  void frameworkIterationsTrackRemainingModelBudget() {
    assertThat(new ExecutionBudgetRemaining(3_600_000, 128).maxIterations()).isEqualTo(130);
    assertThat(new ExecutionBudgetRemaining(50_000, 1).maxIterations()).isEqualTo(3);
    assertThatThrownBy(() -> new ExecutionBudgetRemaining(0, 0).phaseDeadline())
        .isInstanceOf(IllegalStateException.class);
  }
}
