package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.engine.research.PlanFilesystem;
import io.agentscope.core.agent.RuntimeContext;
import java.util.List;
import org.junit.jupiter.api.Test;

class PlanFilesystemSemanticsTest {
  private final TaskStore tasks = mock(TaskStore.class);
  private final ExecutionLease lease =
      ExecutionLease.builder()
          .ownerId("owner")
          .runId("run")
          .taskId("task")
          .conversationId("conversation")
          .build();
  private final RuntimeContext context =
      RuntimeContext.builder().userId("owner").sessionId("run").build();
  private final PlanFilesystem filesystem = new PlanFilesystem(tasks, lease);

  @Test
  void noPlanIsNotAnExistingReadableFile() {
    plan(null);
    assertThat(filesystem.exists(context, "plans/PLAN.md")).isFalse();
    assertThat(filesystem.read(context, "plans/PLAN.md", 0, 0).isSuccess()).isFalse();
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(new ConversationSnapshot(null, List.of(), 0));
    assertThat(filesystem.exists(context, "plans/PLAN.md")).isFalse();
    assertThat(filesystem.read(context, "plans/PLAN.md", 0, 0).isSuccess()).isFalse();
  }

  @Test
  void emptyPersistedPlanExistsAndReadsAsEmpty() {
    plan("");
    assertThat(filesystem.exists(context, "/plans/PLAN.md")).isTrue();
    assertThat(filesystem.read(context, "plans/PLAN.md", 0, 0).fileData().content()).isEmpty();
  }

  @Test
  void readUsesZeroBasedLinesAndNonPositiveLimitMeansRemainingLines() {
    plan("first\nsecond\nthird\n");
    assertThat(filesystem.read(context, "plans/PLAN.md", 1, 1).fileData().content())
        .isEqualTo("second");
    assertThat(filesystem.read(context, "plans/PLAN.md", 1, 0).fileData().content())
        .isEqualTo("second\nthird\n");
    assertThat(filesystem.read(context, "plans/PLAN.md", -2, 1).fileData().content())
        .isEqualTo("first");
    assertThat(filesystem.read(context, "plans/PLAN.md", 2, Integer.MAX_VALUE).fileData().content())
        .isEqualTo("third\n");
    assertThat(filesystem.read(context, "plans/PLAN.md", 4, 1).isSuccess()).isFalse();
  }

  @Test
  void unauthorizedReadsDoNotConsultTaskStorage() {
    assertThat(filesystem.exists(RuntimeContext.empty(), "plans/PLAN.md")).isFalse();
    assertThat(filesystem.read(context, "/etc/passwd", 0, 0).isSuccess()).isFalse();
    verifyNoInteractions(tasks);
  }

  private void plan(String value) {
    var task = TaskView.builder().id("task").plan(value).build();
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(new ConversationSnapshot(null, List.of(task), 0));
  }
}
