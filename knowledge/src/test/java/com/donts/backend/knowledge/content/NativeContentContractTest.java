package com.donts.backend.knowledge.content;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import org.junit.jupiter.api.Test;

class NativeContentContractTest {
  @Test
  void rejectsPrototypeVersionsInsteadOfInterpretingLegacyTrees() {
    for (int version : new int[] {1, 2, 3}) {
      String json =
          """
          {"schemaVersion":%d,"root":{"type":"doc","content":[
            {"type":"paragraph","attrs":{"blockId":"p"}}
          ]}}
          """
              .formatted(version);
      assertThatThrownBy(() -> JsonUtils.fromJson(json, DocumentContent.class))
          .as("原型版本 %s 不再属于公开正文协议", version)
          .isInstanceOf(RuntimeException.class);
    }
  }

  @Test
  void roundTripsNativeContentWithoutPublishingPrototypeRoot() {
    String json =
        """
        {"schemaVersion":4,"editor":{"type":"doc","content":[
          {"type":"paragraph","attrs":{"blockId":"p"},"content":[
            {"type":"text","text":"原生正文"}
          ]}
        ]}}
        """;
    DocumentContent content = JsonUtils.fromJson(json, DocumentContent.class);
    assertThat(content.schemaVersion()).isEqualTo(4);
    assertThat(content.plainText()).isEqualTo("原生正文");
    assertThat(JsonUtils.toJson(content)).contains("\"editor\"").doesNotContain("\"root\"");
    assertThat(JsonUtils.fromJson(JsonUtils.toJson(content), DocumentContent.class))
        .isEqualTo(content);
  }

  @Test
  void rejectsRootFieldEvenWhenExplicitlyNull() {
    String json =
        """
        {"schemaVersion":4,"root":null,"editor":{"type":"doc","content":[
          {"type":"paragraph","attrs":{"blockId":"p"}}
        ]}}
        """;
    assertThatThrownBy(() -> JsonUtils.fromJson(json, DocumentContent.class))
        .isInstanceOf(RuntimeException.class);
  }
}
