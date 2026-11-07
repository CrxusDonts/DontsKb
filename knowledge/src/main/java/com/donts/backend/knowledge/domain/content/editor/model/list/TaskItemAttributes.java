package com.donts.backend.knowledge.domain.content.editor.model.list;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;

/**
 * TaskItemAttributes 的不可变类型化属性。
 *
 * @param blockId 块的稳定身份；同时保留字段存在性。
 * @param checked 任务是否完成；同时保留字段存在性。
 */
public record TaskItemAttributes(FieldValue<String> blockId, FieldValue<Boolean> checked) {
  public TaskItemAttributes {
    NodeRules.requireField(blockId);
    NodeRules.requireField(checked);
    NodeRules.blockId(blockId);
    if (NodeRules.defaulted(checked, false) == null) {
      NodeRules.fail();
    }
  }
}
