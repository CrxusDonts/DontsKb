package com.donts.backend.knowledge.domain.content.editor.model.text;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;

/**
 * BlockAttributes 的不可变类型化属性。
 *
 * @param blockId 块的稳定身份；同时保留字段存在性。
 */
public record BlockAttributes(FieldValue<String> blockId) {
  public BlockAttributes {
    NodeRules.requireField(blockId);
    NodeRules.blockId(blockId);
  }
}
