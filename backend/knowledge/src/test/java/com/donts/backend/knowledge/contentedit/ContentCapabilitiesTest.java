package com.donts.backend.knowledge.contentedit;

import static com.donts.backend.knowledge.contentedit.SemanticOperationsTest.*;
import static org.assertj.core.api.Assertions.*;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class ContentCapabilitiesTest {
  @Test
  void everyNativeNodeHasRealAttributesAndAnExampleAcceptedByItsOwnTypedParser() {
    Map<String, Object> result = DRAFTS.capabilities("all");
    var details = (List<Map<String, Object>>) result.get("details");
    assertThat(details).hasSize(28);
    assertThat(details)
        .extracting(d -> d.get("type"))
        .containsExactlyInAnyOrderElementsOf(
            Arrays.stream(EditorNodeType.values()).map(EditorNodeType::getCode).toList());
    for (var entry : details) {
      var node = JsonUtils.fromJson(JsonUtils.toJson(entry.get("example")), EditorNode.class);
      assertThat(node.type().getCode()).isEqualTo(entry.get("type"));
      assertThat(entry.get("attributes")).isInstanceOf(List.class);
    }
    assertThat(result.get("marks"))
        .isEqualTo(
            List.of(
                "bold", "italic", "strike", "underline", "code", "link", "highlight", "textColor"));
  }

  @Test
  void tableDiscoveryContainsItsActualActionsAndDoesNotLoadUnrelatedNodeDetails() {
    var result = DRAFTS.capabilities("table");
    assertThat((List<?>) result.get("details")).hasSize(4);
    String encoded = JsonUtils.toJson(result);
    assertThat(encoded)
        .contains("merge_cells", "insert_row", "colwidth", "rowspan")
        .doesNotContain("externalResources");
  }

  @Test
  void summaryRemainsCompactAndUnknownFamiliesAreAnExplicitInputError() {
    assertThat(DRAFTS.capabilities(null)).doesNotContainKey("details");
    assertThatThrownBy(() -> DRAFTS.capabilities("made-up"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
  }

  @Test
  void markDetailsUseTheAuthoritativePaletteAndActuallyValidExamples() {
    var result = DRAFTS.capabilities("text");
    var marks = (List<Map<String, Object>>) result.get("markDetails");
    assertThat(marks).hasSize(8);
    for (var detail : marks) {
      var example = JsonUtils.fromJson(JsonUtils.toJson(detail.get("example")), EditorMark.class);
      assertThat(example.type()).isEqualTo(detail.get("type"));
    }
    var color =
        marks.stream().filter(m -> m.get("type").equals("textColor")).findFirst().orElseThrow();
    assertThat((List<?>) color.get("colors")).hasSize(6);
  }
}
