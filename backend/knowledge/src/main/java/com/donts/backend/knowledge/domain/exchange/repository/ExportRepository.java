package com.donts.backend.knowledge.domain.exchange.repository;

import com.donts.backend.knowledge.domain.exchange.model.ExportPage;
import java.util.Map;
import java.util.Set;

public interface ExportRepository {
  /** 在调用方的只读事务中批量加载所选活动文档及其关联。 */
  Map<String, ExportPage> readOwned(String ownerId, Set<String> documentIds);
}
