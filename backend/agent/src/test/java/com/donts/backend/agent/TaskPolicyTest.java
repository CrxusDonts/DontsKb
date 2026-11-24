package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.domain.task.model.TaskSubmission;
import com.donts.backend.agent.domain.task.service.TaskPolicy;
import com.donts.backend.common.error.BusinessException;
import java.util.List;
import org.junit.jupiter.api.Test;

class TaskPolicyTest {
  @Test
  void taskSubmissionNormalizesContextBeforeAdmission() {
    String operation = "00000000-0000-0000-0000-000000000001";
    String first = "00000000-0000-0000-0000-000000000002";
    String second = "00000000-0000-0000-0000-000000000003";
    TaskSubmission simple = TaskSubmission.normalize(operation, "  提问  ", null, null);
    assertThat(simple.goal()).isEqualTo("提问");
    assertThat(simple.contextIds()).isEmpty();
    TaskSubmission research =
        TaskSubmission.normalize(
            operation, "研究", List.of(second, first, second), List.of(first, first));
    assertThat(research.contextIds()).containsExactly(first, second, "capture:" + first);
  }

  @Test
  void agentAcceptsOptionalMixedContextButKeepsCombinedLimit() {
    String operation = "00000000-0000-0000-0000-000000000001";
    List<String> ids =
        java.util.stream.IntStream.rangeClosed(2, 7)
            .mapToObj(n -> "00000000-0000-0000-0000-%012d".formatted(n))
            .toList();
    assertThat(TaskSubmission.normalize(operation, "统一任务", null, null).goal()).isEqualTo("统一任务");
    assertThat(
            TaskSubmission.normalize(operation, "统一任务", ids.subList(0, 3), ids.subList(3, 5))
                .contextIds())
        .hasSize(5);
    assertThatThrownBy(
            () -> TaskSubmission.normalize(operation, "统一任务", ids.subList(0, 3), ids.subList(3, 6)))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void acceptsUnicodeButRejectsBlankOversizedOrBrokenGoals() {
    assertThat(TaskPolicy.goal("  解释知识库\n  ")).isEqualTo("解释知识库");
    for (String text : new String[] {" ", "x".repeat(18001), "\uD800"}) {
      assertThatThrownBy(() -> TaskPolicy.goal(text)).isInstanceOf(BusinessException.class);
    }
  }

  @Test
  void frameworkEndAloneCannotSatisfyCompletion() {
    assertThat(TaskPolicy.answerComplete(1, 1, "回答", false, false)).isTrue();
    assertThat(TaskPolicy.answerComplete(1, 2, "回答", false, false)).isFalse();
    assertThat(TaskPolicy.answerComplete(1, 1, "", false, false)).isFalse();
    assertThat(TaskPolicy.answerComplete(1, 1, "回答", true, false)).isFalse();
    assertThat(TaskPolicy.answerComplete(1, 1, "回答", false, true)).isFalse();
    assertThat(TaskPolicy.answerComplete(1, 1, "文".repeat(22000), false, false)).isFalse();
  }

  @Test
  void validatesReplayCursorWithoutSilentlySkippingMissingEvents() {
    assertThat(TaskPolicy.needsSnapshot(8, 9, 10)).isFalse();
    assertThat(TaskPolicy.needsSnapshot(7, 9, 10)).isTrue();
    assertThat(TaskPolicy.needsSnapshot(11, 9, 10)).isTrue();
    assertThatThrownBy(() -> TaskPolicy.needsSnapshot(-1, 9, 10))
        .isInstanceOf(BusinessException.class);
  }
}
