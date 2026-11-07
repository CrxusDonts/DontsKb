package com.donts.backend.knowledge.infrastructure.content.json;

import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import java.util.Map;
import tools.jackson.core.JsonGenerator;
import tools.jackson.databind.SerializationContext;
import tools.jackson.databind.ser.std.StdSerializer;

/**
 * 输出原有Tiptap字段，不泄露Java具体类型、属性包装或派生行为。
 */
final class EditorNodeSerializer extends StdSerializer<EditorNode> {
  EditorNodeSerializer() {
    super(EditorNode.class);
  }

  @Override
  public void serialize(EditorNode node, JsonGenerator output, SerializationContext context) {
    output.writeStartObject();
    output.writeStringProperty("type", node.type().getCode());
    Map<String, Object> attributes = TiptapNodes.attributes(node);
    if (attributes != null) {
      output.writeName("attrs");
      context.writeValue(output, attributes);
    }
    if (node.text() != null) {
      output.writeStringProperty("text", node.text());
    }
    if (node.content() != null) {
      output.writeName("content");
      context.writeValue(output, node.content());
    }
    if (node.marks() != null) {
      output.writeName("marks");
      context.writeValue(output, node.marks());
    }
    output.writeEndObject();
  }
}
