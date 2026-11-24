package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.state.InMemoryAgentStateStore;
import org.junit.jupiter.api.Test;

class FrameworkResumeTest {
  @Test
  void restoredNativeStateUsesCurrentRunForFrameworkShutdownSaveWithoutLosingPlan() {
    var store = new InMemoryAgentStateStore();
    var previous =
        AgentState.builder().userId("owner").sessionId("old-run").summary("前序材料").build();
    previous.getPlanModeContext().setPlanActive(true);
    store.save("owner", "task", "agent_state", previous);
    var lease =
        RunLease.builder()
            .runId("new-run")
            .taskId("task")
            .conversationId("conversation")
            .ownerId("owner")
            .sessionDigest("digest")
            .fencing(2)
            .goalRevision(1)
            .build();
    var guarded = new FencedAgentStateStore(store, mock(TaskFence.class), lease);
    var loaded = guarded.getVersioned("owner", "new-run", "agent_state", AgentState.class).value();
    assertThat(loaded.getSessionId()).isEqualTo("new-run");
    assertThat(loaded.getSummary()).isEqualTo("前序材料");
    assertThat(loaded.getPlanModeContext().isPlanActive()).isTrue();
  }
}
