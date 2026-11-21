package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.common.json.JsonUtils;
import org.junit.jupiter.api.Test;

class SandboxSnapshotTest {
  @Test
  void publicSnapshotsAndEventsCarryRecoveryStateWithoutFrameworkSecrets() {
    var sandbox =
        SandboxTaskView.builder()
            .status("running")
            .resumable(true)
            .executionStatus("succeeded")
            .build();
    var task = TaskView.builder().id("task").sandbox(sandbox).build();
    var event =
        EventPayload.builder()
            .task(task)
            .sandbox(SandboxEventView.builder().kind(SandboxEventKind.STATE).state(sandbox).build())
            .build();
    String json = JsonUtils.toJson(event);
    assertThat(json)
        .contains("sandbox_state", "resumable", "workspaceOutputs")
        .doesNotContain("sealedState", "envdAccessToken", "remoteId", "objectKey");
    assertThat(JsonUtils.fromJson(json, EventPayload.class).sandbox().kind())
        .isEqualTo(SandboxEventKind.STATE);
    assertThat(TaskView.builder().build().workspaceOutputs()).isEmpty();
  }
}
