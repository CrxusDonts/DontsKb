package com.donts.backend.knowledge.domain.content.editor.model.list;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import java.util.Set;

/**
 * OrderedListAttributes 的不可变类型化属性。
 *
 * @param blockId 块的稳定身份；同时保留字段存在性。
 * @param start   有序列表起始序号；同时保留字段存在性。
 * @param type    有序列表编号样式；同时保留字段存在性。
 */
public record OrderedListAttributes(
    FieldValue<String> blockId, FieldValue<Integer> start, FieldValue<String> type) {
  public OrderedListAttributes {
    NodeRules.requireField(blockId);
    NodeRules.requireField(start);
    NodeRules.requireField(type);
    NodeRules.blockId(blockId);
    NodeRules.integer(NodeRules.defaulted(start, 1), 1, 999_999_999);
    NodeRules.choice(type.value(), true, Set.of("1", "a", "A", "i", "I"));
  }
}
