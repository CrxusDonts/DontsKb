package com.donts.backend.agent.application.embedding.port;

import java.util.Map;

/** 对本次已授权的内置工具摘要计算相似度。未配置或不可用时由调用方继续词项检索。 */
@FunctionalInterface
public interface ToolSemanticSearch {
  Map<String, Double> similarities(String ownerId, String query, Map<String, String> descriptions);
}
