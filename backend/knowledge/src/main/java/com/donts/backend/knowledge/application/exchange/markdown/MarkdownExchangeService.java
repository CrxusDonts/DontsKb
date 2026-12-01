package com.donts.backend.knowledge.application.exchange.markdown;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownDocumentExport;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownExportResult;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportPlan;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.application.exchange.port.MarkdownCodec;
import com.donts.backend.knowledge.domain.document.model.Document;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class MarkdownExchangeService {
  /**
   * Markdown 转换与输入校验边界，预览不触发持久化。
   */
  private final MarkdownCodec codec;

  /**
   * 既有活动文档读取入口，统一校验可信归属与回收站状态。
   */
  private final DocumentService documents;

  /**
   * 可选附件元数据公开边界，不读取资源字节。
   */
  private final ObjectProvider<AssetApi> assets;

  public MarkdownImportResult preview(String ownerId, String markdown) {
    MarkdownImportPlan plan = codec.prepare(markdown);
    if (plan.assetIds().isEmpty()) {
      return plan.resolve(Map.of());
    }
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    Map<String, AssetView> metadata = api.requireOwned(ownerId, plan.assetIds());
    return plan.resolve(metadata);
  }

  public MarkdownDocumentExport export(String ownerId, String documentId) {
    // 1. 先通过既有用例读取自己活动的文档，拒绝后不能把正文送入转换器。
    Document document = documents.get(ownerId, documentId);

    // 2. 转换当前正文，保留读取时的标题与修订供调用方核对，不另建保存链路。
    MarkdownExportResult rendered = codec.render(document.content());
    return new MarkdownDocumentExport(
        document.id(),
        document.title(),
        document.revision(),
        rendered.markdown(),
        rendered.warnings());
  }
}
