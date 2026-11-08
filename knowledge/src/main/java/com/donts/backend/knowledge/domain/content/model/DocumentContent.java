package com.donts.backend.knowledge.domain.content.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetReference;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetUsage;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.service.EditorContent;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 当前唯一正文协议：经过完整校验的不可变原生编辑器树。
 *
 * @param schemaVersion 正文协议版本，当前仅支持4
 * @param editor        原生编辑器根节点，不允许为空
 */
public record DocumentContent(int schemaVersion, EditorNode editor) {
  public DocumentContent {
    // 明确拒绝原型及未知版本，所有业务流程只处理一种权威正文结构。
    if (schemaVersion != 4 || editor == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    EditorContent.validate(editor);
  }

  /**
   * 返回正文首现顺序的不可变去重资源引用；同资源任一图片用途会提升image标记。
   * 这里只提取结构，不执行资源归属、媒体类型或对象存储校验。
   */
  public List<ContentAssetReference> assetReferences() {
    Map<String, ContentAssetReference> unique = new LinkedHashMap<>();
    for (EditorAssetReference reference : nativeAssetReferences()) {
      boolean image =
          reference.usage() == EditorAssetUsage.IMAGE
              || reference.usage() == EditorAssetUsage.DIAGRAM_PREVIEW;
      ContentAssetReference previous = unique.get(reference.assetId());
      if (previous == null || (image && !previous.image())) {
        unique.put(reference.assetId(), new ContentAssetReference(reference.assetId(), image));
      }
    }
    return List.copyOf(unique.values());
  }

  public List<EditorAssetReference> nativeAssetReferences() {
    return EditorContent.assetReferences(editor);
  }

  public String plainText() {
    return EditorContent.plainText(editor);
  }
}
