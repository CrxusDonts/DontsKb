package com.donts.backend.knowledge.application.exchange.dto;

import com.donts.backend.asset.api.AssetApi.AssetView;
import java.util.List;
import java.util.Map;

/**
 * 已有界解析的纯转换计划；库 AST 留在适配器中，应用只补充可信的只读资源元数据。
 */
public interface MarkdownImportPlan {
  List<String> assetIds();

  /** 按 AST 中引用的标识取元数据，支持多个离线文件共享同一批元数据。 */
  MarkdownImportResult resolve(Map<String, AssetView> metadata);
}
