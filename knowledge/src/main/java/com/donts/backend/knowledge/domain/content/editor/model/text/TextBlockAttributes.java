package com.donts.backend.knowledge.domain.content.editor.model.text;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import java.util.Set;

/**
 * TextBlockAttributes 的不可变类型化属性。
 *
 * @param blockId   块的稳定身份；同时保留字段存在性。
 * @param textAlign 段落文字对齐方式；同时保留字段存在性。
 */
public record TextBlockAttributes(FieldValue<String> blockId, FieldValue<String> textAlign) {
  public TextBlockAttributes {
    NodeRules.requireField(blockId);
    NodeRules.requireField(textAlign);
    NodeRules.blockId(blockId);
    NodeRules.choice(textAlign.value(), true, Set.of("left", "center", "right"));
  }
}
