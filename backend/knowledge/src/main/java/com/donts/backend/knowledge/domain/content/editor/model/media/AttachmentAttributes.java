package com.donts.backend.knowledge.domain.content.editor.model.media;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;

/**
 * AttachmentAttributes 的不可变类型化属性。
 *
 * @param blockId  块的稳定身份；同时保留字段存在性。
 * @param assetId  私有附件资源身份；同时保留字段存在性。
 * @param filename 资源声明文件名；同时保留字段存在性。
 * @param mimeType 资源声明媒体类型；同时保留字段存在性。
 * @param size     资源声明字节数；同时保留字段存在性。
 * @param alt      图片或附件的替代文字；同时保留字段存在性。
 */
public record AttachmentAttributes(
    FieldValue<String> blockId,
    FieldValue<String> assetId,
    FieldValue<String> filename,
    FieldValue<String> mimeType,
    FieldValue<Long> size,
    FieldValue<String> alt) {
  public AttachmentAttributes {
    NodeRules.requireField(blockId);
    NodeRules.requireField(assetId);
    NodeRules.requireField(filename);
    NodeRules.requireField(mimeType);
    NodeRules.requireField(size);
    NodeRules.requireField(alt);
    NodeRules.blockId(blockId);
    NodeRules.uuid(NodeRules.required(assetId));
    NodeRules.string(NodeRules.required(filename), false, 1_048_576);
    NodeRules.string(NodeRules.required(mimeType), false, 255);
    NodeRules.integer(NodeRules.required(size), 0, 20 * 1024 * 1024);
    NodeRules.optionalString(alt, 1_048_576);
  }
}
