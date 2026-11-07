package com.donts.backend.knowledge.application.content;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.document.model.Document;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

/**
 * 根据已授权的同一正文快照返回引用资源，不以独立查询重新读取文档状态。
 */
@Service
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
public class ContentAssetService {
  /**
   * 活动文档与可信归属的统一读取边界。
   */
  private final DocumentService documents;

  /**
   * 一次批量校验并按正文引用顺序返回的附件元数据能力。
   */
  private final DocumentAssetValidator validator;

  public List<AssetView> list(String ownerId, String documentId) {
    Document document = documents.get(ownerId, documentId);
    return validator.validateOwned(ownerId, document.content());
  }
}
