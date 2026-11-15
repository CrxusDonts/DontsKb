package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.content.editor.model.text.*;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.List;
import org.junit.jupiter.api.Test;

class NativeCreatePayloadTest {
  @Test
  void frozenNativeContentRoundTripsWithoutReinterpretationAsPlainText() {
    DocumentContent nativeContent =
        new DocumentContent(
            4,
            new DocNode(List.of(new HeadingNode("heading", 2, List.of(new TextNode("章节", null))))));
    var payload =
        new CreateProposalContent(
            "11111111-1111-4111-8111-111111111111", "标题", "## 章节", nativeContent);
    var restored = JsonUtils.fromJson(JsonUtils.toJson(payload), CreateProposalContent.class);
    assertThat(restored.content()).isEqualTo(nativeContent);
    assertThat(restored.content().editor().children().getFirst()).isInstanceOf(HeadingNode.class);
  }
}
