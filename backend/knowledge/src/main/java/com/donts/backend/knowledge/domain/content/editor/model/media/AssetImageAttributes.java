package com.donts.backend.knowledge.domain.content.editor.model.media;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import java.util.Set;

/**
 * AssetImageAttributes 的不可变类型化属性。
 *
 * @param blockId      块的稳定身份；同时保留字段存在性。
 * @param assetId      私有附件资源身份；同时保留字段存在性。
 * @param filename     资源声明文件名；同时保留字段存在性。
 * @param mimeType     资源声明媒体类型；同时保留字段存在性。
 * @param size         资源声明字节数；同时保留字段存在性。
 * @param alt          图片或附件的替代文字；同时保留字段存在性。
 * @param widthPercent 块宽度百分比；同时保留字段存在性。
 * @param alignment    块水平对齐方式；同时保留字段存在性。
 * @param blockHeight  块的固定显示高度；同时保留字段存在性。
 */
public record AssetImageAttributes(
    FieldValue<String> blockId,
    FieldValue<String> assetId,
    FieldValue<String> filename,
    FieldValue<String> mimeType,
    FieldValue<Long> size,
    FieldValue<String> alt,
    FieldValue<Integer> widthPercent,
    FieldValue<String> alignment,
    FieldValue<Integer> blockHeight) {
  public AssetImageAttributes {
    NodeRules.requireField(blockId);
    NodeRules.requireField(assetId);
    NodeRules.requireField(filename);
    NodeRules.requireField(mimeType);
    NodeRules.requireField(size);
    NodeRules.requireField(alt);
    NodeRules.requireField(widthPercent);
    NodeRules.requireField(alignment);
    NodeRules.requireField(blockHeight);
    NodeRules.blockId(blockId);
    NodeRules.uuid(NodeRules.required(assetId));
    NodeRules.string(NodeRules.required(filename), false, 1_048_576);
    NodeRules.string(NodeRules.required(mimeType), false, 255);
    NodeRules.integer(NodeRules.required(size), 0, 20L * 1024 * 1024);
    NodeRules.optionalString(alt, 1_048_576);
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
