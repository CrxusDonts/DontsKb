package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.common.error.BusinessException;
import org.junit.jupiter.api.Test;

class DocumentWorkflowInputTest {
  private static final String CAPTURE = "95242590-b834-4c1b-9177-8d508eeafd90";
  private static final String DOCUMENT = "21ebc55a-cc17-470e-969a-a20fec269d43";

  @Test
  void differentProvidedTextIsAChangeToTheIdempotencyInput() {
    var first = capture("provided_text", "会议材料");
    var second = capture("provided_text", "更新后的会议材料");

    assertThat(first.normalized().digest()).isNotEqualTo(second.normalized().digest());
    assertThat(first.normalized().toString()).doesNotContain("会议材料");
  }

  @Test
  void resolvesOnlyTheExplicitTarget() {
    var target =
        DocumentWorkflowInput.builder()
            .type("replace_article_diagram")
            .documentId(DOCUMENT)
            .baseRevision(4L)
            .blockId("figure-one")
            .build()
            .normalized();

    assertThat(target.contextId()).isEqualTo(DOCUMENT);
    assertThat(target.view("read_source").blockId()).isEqualTo("figure-one");
    assertThatThrownBy(() -> target.toBuilder().captureId(CAPTURE).build().normalized())
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void refusesMissingOrUnexpectedBody() {
    assertThatThrownBy(() -> capture("provided_text", " ").normalized())
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> capture("auto", "正文").normalized())
        .isInstanceOf(BusinessException.class);
  }

  private static DocumentWorkflowInput capture(String sourceMode, String text) {
    return DocumentWorkflowInput.builder()
        .type("organize_capture")
        .captureId(CAPTURE)
        .captureRevision(2L)
        .sourceMode(sourceMode)
        .providedText(text)
        .build();
  }
}
