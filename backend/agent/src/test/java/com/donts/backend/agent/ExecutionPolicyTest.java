package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import org.junit.jupiter.api.Test;

class ExecutionPolicyTest {
  @Test
  void defaultsAreGenerousAndBounded() {
    var limits = ExecutionLimits.defaults();
    assertThat(limits.activeMillis()).isEqualTo(3_600_000L);
    assertThat(limits.modelRequests()).isEqualTo(128);
    assertThat(limits.toolCalls()).isEqualTo(512);
    assertThat(limits.outputTokens()).isEqualTo(1_048_576);
    assertThat(limits.candidateRepairs()).isEqualTo(16);
    assertThat(limits.targetRepairs()).isEqualTo(64);
    assertThat(ExecutionLimits.deploymentDefaults().activeMillis()).isEqualTo(14_400_000L);
  }

  @Test
  void boundsRejectInvalidRequestsAndClampExistingSettings() {
    var bounds = ExecutionLimits.deploymentDefaults();
    assertThatThrownBy(() -> new ExecutionLimits(59_999, 1, 1, 16_384, 16, 64))
        .isInstanceOf(IllegalArgumentException.class);
    var restricted = new ExecutionLimits(60_000, 1, 1, 16_384, 16, 64);
    assertThat(ExecutionLimits.defaults().boundedBy(restricted)).isEqualTo(restricted);
    assertThat(ExecutionLimits.defaults().boundedBy(bounds)).isEqualTo(ExecutionLimits.defaults());
  }
}
