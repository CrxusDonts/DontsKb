package com.donts.backend.knowledge.domain.content.editor.model.media;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import java.util.Set;

/**
 * DiagramAttributes 的不可变类型化属性。
 *
 * @param blockId        块的稳定身份；同时保留字段存在性。
 * @param sourceAssetId  可编辑图表源资源身份；同时保留字段存在性。
 * @param previewAssetId 图表预览图资源身份；同时保留字段存在性。
 * @param title          作品或图表标题；同时保留字段存在性。
 * @param widthPercent   块宽度百分比；同时保留字段存在性。
 * @param alignment      块水平对齐方式；同时保留字段存在性。
 * @param blockHeight    块的固定显示高度；同时保留字段存在性。
 */
public record DiagramAttributes(
    FieldValue<String> blockId,
    FieldValue<String> sourceAssetId,
    FieldValue<String> previewAssetId,
    FieldValue<String> title,
    FieldValue<Integer> widthPercent,
    FieldValue<String> alignment,
    FieldValue<Integer> blockHeight) {
  public DiagramAttributes {
    NodeRules.requireField(blockId);
    NodeRules.requireField(sourceAssetId);
    NodeRules.requireField(previewAssetId);
    NodeRules.requireField(title);
    NodeRules.requireField(widthPercent);
    NodeRules.requireField(alignment);
    NodeRules.requireField(blockHeight);
    NodeRules.blockId(blockId);
    NodeRules.string(NodeRules.defaulted(title, "图表"), true, 200);
    if ((sourceAssetId.value() == null) != (previewAssetId.value() == null)) {
      NodeRules.fail();
    }
    if (sourceAssetId.value() != null) {
      NodeRules.uuid(sourceAssetId.value());
      NodeRules.uuid(previewAssetId.value());
      if (sourceAssetId.value().equals(previewAssetId.value())) {
        NodeRules.fail();
      }
    }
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
