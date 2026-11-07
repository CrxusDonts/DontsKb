package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import io.agentscope.core.state.*;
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
        new ExecutionLease(
            "new-run",
            "task",
            "conversation",
            "owner",
            "digest",
            2,
            "goal",
            1,
            "model",
            "v1",
            HistoryWindow.freeze(java.util.List.of()),
            "research",
            "");
    var guarded = new FencedAgentStateStore(store, mock(TaskStore.class), lease);
    var loaded = guarded.getVersioned("owner", "new-run", "agent_state", AgentState.class).value();
    assertThat(loaded.getSessionId()).isEqualTo("new-run");
    assertThat(loaded.getSummary()).isEqualTo("前序材料");
    assertThat(loaded.getPlanModeContext().isPlanActive()).isTrue();
  }
}
