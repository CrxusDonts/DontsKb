package com.donts.backend.knowledge.application.content;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetReference;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMediaTypes;
import com.donts.backend.knowledge.domain.content.model.ContentAssetReference;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/**
 * 正文引用的跨模块元数据校验，不解析图片字节或访问对象存储。
 */
@Component
@RequiredArgsConstructor
public class DocumentAssetValidator {
  /**
   * HTML 嵌入块允许的最大字节数（5 MiB）。
   */
  private static final long MAX_HTML_EMBED_BYTES = 5L * 1024 * 1024;

  /**
   * 可选附件模块的公开入口，基础正文不触发该依赖的解析。
   */
  private final ObjectProvider<AssetApi> assets;

  public List<AssetView> validateOwned(String ownerId, DocumentContent content) {
    // 1. 领域对象已提供去重、保序及图片用途合并；无引用时不要求开启附件。
    List<ContentAssetReference> references = content.assetReferences();
    if (references.isEmpty()) {
      return List.of();
    }
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }

    // 2. 一次批量读取完整归属，缺失和非归属统一拒绝，不发起逐项查询。
    List<String> ids = references.stream().map(ContentAssetReference::assetId).toList();
    List<AssetView> metadata = api.listOwned(ownerId, ids);
    Map<String, AssetView> byId = new HashMap<>();
    for (AssetView asset : metadata) {
      byId.put(asset.id(), asset);
    }
    if (metadata.size() != references.size()
        || byId.size() != references.size()
        || !byId.keySet().containsAll(ids)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }

    // 3. 全部归属通过后校验图片用途，按正文首现顺序返回不可变元数据。
    List<AssetView> ordered = new ArrayList<>(references.size());
    for (ContentAssetReference reference : references) {
      AssetView asset = byId.get(reference.assetId());
      if (reference.image()
          && !EditorMediaTypes.SUPPORTED_IMAGE_MIME_TYPES.contains(asset.contentType())) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      ordered.add(asset);
    }
    // 4. 原生树的同一资源可能承担多个角色，逐次校验声明，不因 ID 去重丢掉用途。
    for (EditorAssetReference reference : content.nativeAssetReferences()) {
      AssetView asset = byId.get(reference.assetId());
      if ((reference.filename() != null && !reference.filename().equals(asset.fileName()))
          || (reference.mimeType() != null && !reference.mimeType().equals(asset.contentType()))
          || (reference.size() != null && reference.size().longValue() != asset.size())) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      boolean valid =
          switch (reference.usage()) {
            case IMAGE -> EditorMediaTypes.SUPPORTED_IMAGE_MIME_TYPES.contains(asset.contentType());
            case ATTACHMENT -> true;
            case HTML_EMBED ->
                EditorMediaTypes.HTML_MIME_TYPE.equals(asset.contentType())
                    && asset.size() <= MAX_HTML_EMBED_BYTES;
            case DIAGRAM_SOURCE ->
                EditorMediaTypes.PLAIN_TEXT_MIME_TYPE.equals(asset.contentType());
            case DIAGRAM_PREVIEW -> EditorMediaTypes.PNG_MIME_TYPE.equals(asset.contentType());
          };
      if (!valid) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return List.copyOf(ordered);
  }
}
