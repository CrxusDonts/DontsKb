package com.donts.backend.agent.schedule;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.schedule.AgentSchedules;
import com.donts.backend.agent.application.schedule.ScheduleToolHandler;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.common.json.JsonUtils;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ScheduleToolTest {
  private final AgentSchedules schedules = mock(AgentSchedules.class);
  private final Clock clock = Clock.fixed(Instant.parse("2026-12-01T16:30:00Z"), ZoneOffset.UTC);
  private final ScheduleToolHandler tool = new ScheduleToolHandler(schedules, clock);
  private final RunLease lease = RunLease.builder().taskId("test-task").build();
  private final ToolCall call = ToolCall.builder().lease(lease).callId("model-call").build();

  @Test
  void createsThroughTheCurrentRunAndReturnsTheServerTimeForRelativeRequests() {
    var schema = tool.inputSchema(false);
    tool.invoke(
        schema.decode(
            Map.of(
                "action",
                "create",
                "type",
                "cron",
                "cron",
                "0 18 * * 5",
                "timeZone",
                "Asia/Shanghai",
                "instruction",
                "总结本周进度")),
        call);
    verify(schedules)
        .create(lease, "model-call", "总结本周进度", "cron", null, "0 18 * * 5", "Asia/Shanghai");
    var listed =
        (ToolOutcome.Succeeded<?>) tool.invoke(schema.decode(Map.of("action", "list")), call);
    verify(schedules).list(lease);
    assertThat(JsonUtils.toJson(listed.value())).contains("2026-12-01T16:30:00Z");
  }

  @Test
  void validatesChangeIdentityAndKeepsExistingMessagesReplayable() {
    var schema = tool.inputSchema(false);
    assertThatThrownBy(() -> schema.decode(Map.of("action", "pause", "scheduleId", "x")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                schema.decode(Map.of("action", "pause", "scheduleId", "x", "expectedVersion", 1.5)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> schema.decode(Map.of("action", "list", "ownerId", "someone")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(JsonUtils.toJson(new ExecutionInputs(List.of())))
        .isEqualTo("{\"inputAssetIds\":[]}");
    assertThat(
            JsonUtils.fromJson(
                    "{\"inputAssetIds\":[],\"timeZone\":\"America/New_York\"}",
                    ExecutionInputs.class)
                .timeZone())
        .isEqualTo("America/New_York");
  }
}
