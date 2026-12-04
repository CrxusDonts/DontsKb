package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import org.junit.jupiter.api.Test;

class TaskViewResumeTest {
  @Test
  void snapshotSerializesResumePermissionAndRecomputesItForHistoricalEvents() {
    String historicalSnapshot =
        """
        {
          "goalRevision": 1,
          "status": "blocked",
          "modelRequests": 0,
          "activeMillis": 0,
          "historyTurns": 0,
          "historyOmitted": 0,
          "toolCalls": 0,
          "authorization": 1,
          "blocker": "partial_delivery",
          "deliveries": [
            {
              "deliveryId": "draft",
              "kind": "output",
              "label": "工作区草稿",
              "required": true,
              "status": "draft",
              "reason": "尚未正式发布"
            }
          ]
        }
        """;

    TaskView restored = JsonUtils.fromJson(historicalSnapshot, TaskView.class);
    assertThat(restored.deliveries().getFirst().reason()).isEqualTo("output_unpublished");
    assertThat(restored.canResume()).isTrue();

    String serialized = JsonUtils.toJson(restored);
    assertThat(serialized).contains("\"canResume\":true", "\"reason\":\"output_unpublished\"");
    assertThat(JsonUtils.fromJson(serialized, TaskView.class)).isEqualTo(restored);
  }

  @Test
  void onlyBlockedTasksWithSettledExternalActionsCanResume() {
    TaskView blocked =
        TaskView.builder().status("blocked").blocker("model_request_timeout").build();
    assertThat(blocked.canResume()).isTrue();
    assertThat(blocked.toBuilder().status("cancelled").build().canResume()).isFalse();
    assertThat(blocked.toBuilder().blocker("external_outcome_unknown").build().canResume())
        .isFalse();
    DeliveryItem unverified =
        DeliveryItem.builder()
            .deliveryId("write")
            .kind("mcp_action")
            .label("外部写入")
            .status("unknown")
            .build();
    assertThat(blocked.toBuilder().deliveries(List.of(unverified)).build().canResume()).isFalse();

    for (String status : List.of("executing", "unknown")) {
      ProposalSummary proposal = ProposalSummary.builder().status(status).build();
      assertThat(blocked.toBuilder().proposals(List.of(proposal)).build().canResume()).isFalse();
    }

    DocumentWorkflowView workflow = DocumentWorkflowView.builder().build();
    assertThat(
            blocked.toBuilder().workflow(workflow).blocker("revision_conflict").build().canResume())
        .isFalse();
  }
}
