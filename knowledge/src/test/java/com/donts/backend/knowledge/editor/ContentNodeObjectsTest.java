package com.donts.backend.knowledge.editor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import java.util.List;
import org.junit.jupiter.api.Test;

class ContentNodeObjectsTest {
  @Test
  void typedNodesRetainTheirOriginalWireShape() {
    String json =
        """
        {"type":"heading","attrs":{"blockId":"heading-1","level":2,"textAlign":null},
         "content":[{"type":"text","text":"类型化标题","marks":[]}]}
        """;
    EditorNode node = JsonUtils.fromJson(json, EditorNode.class);

    assertThat(node.getClass().getSimpleName()).isEqualTo("HeadingNode");
    assertThat(node.type()).isEqualTo(EditorNodeType.HEADING);
    assertThat(node.type().getCode()).isEqualTo("heading");
    assertThat(node.type().getDesc()).isNotBlank();
    assertThat(JsonUtils.fromJson(JsonUtils.toJson(node), Object.class))
        .isEqualTo(JsonUtils.fromJson(json, Object.class));
  }

  @Test
  void absentAndExplicitlyEmptyAttributeObjectsKeepDistinctWireShapes() {
    EditorNode absent = JsonUtils.fromJson("{\"type\":\"text\",\"text\":\"文字\"}", EditorNode.class);
    EditorNode explicitNull =
        JsonUtils.fromJson("{\"type\":\"text\",\"attrs\":null,\"text\":\"文字\"}", EditorNode.class);
    EditorNode empty =
        JsonUtils.fromJson("{\"type\":\"text\",\"attrs\":{},\"text\":\"文字\"}", EditorNode.class);

    assertThat(TiptapNodes.attributes(absent)).isNull();
    assertThat(TiptapNodes.attributes(explicitNull)).isNull();
    assertThat(TiptapNodes.attributes(empty)).isEmpty();
    assertThat(JsonUtils.toJson(absent)).doesNotContain("attrs");
    assertThat(JsonUtils.toJson(explicitNull)).isEqualTo(JsonUtils.toJson(absent));
    assertThat(JsonUtils.toJson(empty)).contains("\"attrs\":{}");
  }

  @Test
  void wireBoundaryRejectsUnknownFieldsWrongShapesAndExcessiveDepth() {
    List<String> invalid =
        List.of(
            "{\"type\":\"paragraph\",\"attrs\":{\"blockId\":\"p\"},\"unexpected\":true}",
            "{\"type\":\"paragraph\",\"attrs\":[]}",
            "{\"type\":\"text\",\"text\":3}",
            "{\"type\":\"text\",\"text\":\"x\",\"marks\":{}}",
            "{\"type\":\"paragraph\",\"attrs\":{\"blockId\":\"p\"},\"content\":{}}",
            "{\"type\":\"paragraph\",\"attrs\":{\"blockId\":\"p\"},\"content\":[null]}",
            "{\"type\":\"unknown-node\"}");
    for (String json : invalid) {
      assertThatThrownBy(() -> JsonUtils.fromJson(json, EditorNode.class))
          .as("拒绝非法节点协议：%s", json)
          .isInstanceOf(RuntimeException.class);
    }
    String deep = "{\"type\":\"paragraph\",\"attrs\":{\"blockId\":\"p\"}}";
    for (int index = 0; index < 70; index++) {
      deep =
          "{\"type\":\"blockquote\",\"attrs\":{\"blockId\":\"q"
              + index
              + "\"},\"content\":["
              + deep
              + "]}";
    }
    String excessive = deep;
    assertThatThrownBy(() -> JsonUtils.fromJson(excessive, EditorNode.class))
        .isInstanceOf(RuntimeException.class);
  }

  @Test
  void nodeItselfRejectsInvalidChildrenWithoutDocumentWrapper() {
    String json =
        """
        {"type":"heading","attrs":{"blockId":"heading-1","level":2},
         "content":[{"type":"paragraph","attrs":{"blockId":"paragraph-1"}}]}
        """;

    assertThatThrownBy(() -> JsonUtils.fromJson(json, EditorNode.class))
        .isInstanceOf(RuntimeException.class);
  }
}
