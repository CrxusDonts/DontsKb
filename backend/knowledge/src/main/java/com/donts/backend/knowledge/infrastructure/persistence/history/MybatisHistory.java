package com.donts.backend.knowledge.infrastructure.persistence.history;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.history.model.DocumentVersion;
import com.donts.backend.knowledge.domain.history.model.DocumentVersionSummary;
import com.donts.backend.knowledge.domain.history.model.HistoryEntry;
import com.donts.backend.knowledge.domain.history.repository.DocumentVersionRepository;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisHistory implements DocumentVersionRepository {
  /**
   * 所有历史SQL再次包含文档和账号归属条件。
   */
  private final HistoryMapper mapper;

  @Override
  public List<DocumentVersionSummary> listOwned(String ownerId, String documentId, int limit) {
    return mapper.listOwned(ownerId, documentId, limit);
  }

  @Override
  public List<HistoryEntry> pageOwned(String ownerId, String documentId, Long before, int limit) {
    return mapper.pageOwned(ownerId, documentId, before, limit);
  }

  @Override
  public Optional<HistoryEntry> checkpoint(
      String ownerId, String documentId, long baseRevision, String summary) {
    Long currentRevision = mapper.lockCurrentRevision(ownerId, documentId);
    if (currentRevision == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (currentRevision != baseRevision) {
      return Optional.empty();
    }
    mapper.insertCheckpoint(ownerId, documentId, baseRevision, summary);
    return Optional.ofNullable(mapper.entryOwned(ownerId, documentId, baseRevision));
  }

  @Override
  public Optional<DocumentVersion> findOwned(String ownerId, String documentId, long revision) {
    HistoryRow row = mapper.findOwned(ownerId, documentId, revision);
    if (row == null) {
      return Optional.empty();
    }
    DocumentContent content = JsonUtils.fromJson(row.contentJson(), DocumentContent.class);
    DocumentVersion version =
        new DocumentVersion(row.documentId(), row.revision(), row.title(), content, row.savedAt());
    return Optional.of(version);
  }
}
