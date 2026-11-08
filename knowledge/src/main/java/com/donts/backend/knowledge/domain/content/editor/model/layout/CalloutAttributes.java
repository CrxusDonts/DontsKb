package com.donts.backend.knowledge.domain.content.editor.model.layout;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import java.util.Set;

/**
 * CalloutAttributes 的不可变类型化属性。
 *
 * @param blockId 块的稳定身份；同时保留字段存在性。
 * @param kind    提示块类别；同时保留字段存在性。
 */
public record CalloutAttributes(FieldValue<String> blockId, FieldValue<String> kind) {
  public CalloutAttributes {
    NodeRules.requireField(blockId);
    NodeRules.requireField(kind);
    NodeRules.blockId(blockId);
    NodeRules.choice(NodeRules.required(kind), false, Set.of("note", "tip", "warning"));
  }
}
