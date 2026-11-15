package com.donts.backend.knowledge.domain.history.repository;

import com.donts.backend.knowledge.domain.history.model.DocumentVersion;
import com.donts.backend.knowledge.domain.history.model.DocumentVersionSummary;
import com.donts.backend.knowledge.domain.history.model.HistoryEntry;
import java.util.List;
import java.util.Optional;

/**
 * 读取历史快照；快照由文档保存流程在事务内写入。
 */
public interface DocumentVersionRepository {
  List<DocumentVersionSummary> listOwned(String ownerId, String documentId, int limit);

  /**
   * 读取首个尚未返回修订及其之后的有界历史页。
   */
  List<HistoryEntry> pageOwned(String ownerId, String documentId, Long before, int limit);

  /**
   * 在当前正文修订仍匹配时标记已有快照；已标记则返回原始标记，修订变化返回空。
   */
  Optional<HistoryEntry> checkpoint(
      String ownerId, String documentId, long baseRevision, String summary);

  Optional<DocumentVersion> findOwned(String ownerId, String documentId, long revision);
}
