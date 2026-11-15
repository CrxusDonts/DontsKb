package com.donts.backend.knowledge.domain.content.editor.model.text;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import java.util.Set;

/**
 * CodeBlockAttributes 的不可变类型化属性。
 *
 * @param blockId      块的稳定身份；同时保留字段存在性。
 * @param language     代码语言提示；同时保留字段存在性。
 * @param widthPercent 块宽度百分比；同时保留字段存在性。
 * @param alignment    块水平对齐方式；同时保留字段存在性。
 * @param blockHeight  块的固定显示高度；同时保留字段存在性。
 */
public record CodeBlockAttributes(
    FieldValue<String> blockId,
    FieldValue<String> language,
    FieldValue<Integer> widthPercent,
    FieldValue<String> alignment,
    FieldValue<Integer> blockHeight) {
  public CodeBlockAttributes {
    NodeRules.requireField(blockId);
    NodeRules.requireField(language);
    NodeRules.requireField(widthPercent);
    NodeRules.requireField(alignment);
    NodeRules.requireField(blockHeight);
    NodeRules.blockId(blockId);
    NodeRules.optionalString(language, 1_048_576);
    if (widthPercent.present()) {
      NodeRules.integer(widthPercent.value(), 20, 100);
    }
    if (alignment.present()) {
      NodeRules.choice(alignment.value(), false, Set.of("left", "center", "right"));
    }
    if (blockHeight.value() != null) {
      NodeRules.integer(blockHeight.value(), 160, 1600);
    }
  }
}
