package com.donts.backend.knowledge.application.exchange;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import java.util.List;

/**
 * 已有界解析的纯转换计划；库 AST 留在适配器中，应用只补充可信的只读资源元数据。
 */
public interface MarkdownImportPlan {
  List<String> assetIds();

  MarkdownImportResult resolve(List<AssetView> metadata);
}
