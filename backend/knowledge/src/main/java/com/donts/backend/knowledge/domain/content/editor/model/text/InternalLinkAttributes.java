package com.donts.backend.knowledge.domain.content.editor.model.text;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;

/**
 * InternalLinkAttributes 的不可变类型化属性。
 *
 * @param targetDocumentId 内部链接目标文档身份；同时保留字段存在性。
 * @param targetBlockId    内部链接目标块身份；同时保留字段存在性。
 * @param label            内部链接显示文字；同时保留字段存在性。
 */
public record InternalLinkAttributes(
    FieldValue<String> targetDocumentId,
    FieldValue<String> targetBlockId,
    FieldValue<String> label) {
  public InternalLinkAttributes {
    NodeRules.requireField(targetDocumentId);
    NodeRules.requireField(targetBlockId);
    NodeRules.requireField(label);
    NodeRules.uuid(NodeRules.required(targetDocumentId));
    NodeRules.optionalString(targetBlockId, 64);
    NodeRules.string(NodeRules.required(label), false, 1_048_576);
  }
}
