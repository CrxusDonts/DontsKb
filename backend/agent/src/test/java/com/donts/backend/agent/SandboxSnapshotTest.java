package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.common.json.JsonUtils;
import java.util.List;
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
    var task = TaskView.builder().id("task").sandbox(sandbox).codeArtifacts(List.of()).build();
    var event =
        EventPayload.builder()
            .task(task)
            .sandbox(new SandboxEventView(SandboxEventKind.STATE, sandbox, null, null, null))
            .build();
    String json = JsonUtils.toJson(event);
    assertThat(json)
        .contains("sandbox_state", "resumable", "codeArtifacts")
        .doesNotContain("sealedState", "envdAccessToken", "remoteId", "objectKey");
    assertThat(JsonUtils.fromJson(json, EventPayload.class).sandbox().kind())
        .isEqualTo(SandboxEventKind.STATE);
    assertThat(TaskView.builder().build().codeArtifacts()).isEmpty();
    java.util.Map<String, Object> old =
        new java.util.LinkedHashMap<>(
            JsonUtils.fromJson(JsonUtils.toJson(TaskView.builder().build()), java.util.Map.class));
    old.remove("codeArtifacts");
    old.remove("sandbox");
    assertThat(JsonUtils.fromJson(JsonUtils.toJson(old), TaskView.class).codeArtifacts()).isEmpty();
  }
}
