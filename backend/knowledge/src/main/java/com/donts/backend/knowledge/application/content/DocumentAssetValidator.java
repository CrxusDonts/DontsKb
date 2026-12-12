package com.donts.backend.knowledge.application.content;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetReference;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMediaTypes;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.google.common.collect.Lists;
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

  private static final int ASSET_BATCH_SIZE = 100;

  public List<AssetView> validateOwned(String ownerId, DocumentContent content) {
    return validateBatchOwned(ownerId, List.of(content));
  }

  public List<AssetView> validateBatchOwned(String ownerId, List<DocumentContent> contents) {
    // 每页仍受单篇正文资源上限约束，跨页共享的资源只读取一次。
    Set<String> ids = new LinkedHashSet<>();
    List<EditorAssetReference> declarations = new ArrayList<>();
    for (DocumentContent content : contents) {
      List<EditorAssetReference> references = content.nativeAssetReferences();
      Set<String> pageIds = new LinkedHashSet<>();
      for (EditorAssetReference reference : references) {
        pageIds.add(reference.assetId());
      }
      if (pageIds.size() > ASSET_BATCH_SIZE) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      ids.addAll(pageIds);
      declarations.addAll(references);
    }
    if (ids.isEmpty()) {
      return List.of();
    }
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    Map<String, AssetView> byId = new HashMap<>();
    for (List<String> group : Lists.partition(List.copyOf(ids), ASSET_BATCH_SIZE)) {
      byId.putAll(api.requireOwned(ownerId, group));
    }
    // 每个声明都必须校验，避免跨页复用同一 ID 时漏验不同媒体用途。
    for (EditorAssetReference reference : declarations) {
      AssetView asset = byId.get(reference.assetId());
      if (asset == null) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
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
    return ids.stream().map(byId::get).toList();
  }
}
