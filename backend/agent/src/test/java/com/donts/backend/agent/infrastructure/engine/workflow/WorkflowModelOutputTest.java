package com.donts.backend.agent.infrastructure.engine.workflow;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import java.util.List;
import org.junit.jupiter.api.Test;

class WorkflowModelOutputTest {
  @Test
  void acceptsSplitArgumentsFromOneCompletedCall() {
    var output = new WorkflowModel.Output("draft_capture_article");
    output.accept(fragment("{\"title\":\"会议\",", null));
    output.accept(fragment("\"markdown\":\"周五核对记录。\"}", "completed"));
    assertEquals(
        new CaptureArticleWorkflow.Draft("会议", "周五核对记录。"),
        output.value(CaptureArticleWorkflow.Draft.class));
  }

  @Test
  void rejectsAnIncompleteResponseEvenIfArgumentsAlreadyParse() {
    var output = new WorkflowModel.Output("draft_capture_article");
    output.accept(fragment("{\"title\":\"会议\",\"markdown\":\"周五核对记录。\"}", "incomplete"));
    var error =
        assertThrows(WorkflowBlocked.class, () -> output.value(CaptureArticleWorkflow.Draft.class));
    assertEquals("model_output_incomplete", error.getCode());
  }

  private ChatResponse fragment(String arguments, String reason) {
    return ChatResponse.builder()
        .content(
            List.of(
                ToolUseBlock.builder()
                    .id("draft")
                    .name("draft_capture_article")
                    .content(arguments)
                    .build()))
        .finishReason(reason)
        .build();
  }
}
