package com.donts.backend.knowledge.infrastructure.persistence.trash;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.trash.model.TrashSummary;
import com.donts.backend.knowledge.domain.trash.repository.TrashRepository;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisTrash implements TrashRepository {
  /**
   * 带归属与状态条件的SQL和账号锁入口。
   */
  private final TrashMapper mapper;

  @Override
  public boolean lockOwner(String ownerId) {
    return mapper.lockOwner(ownerId) != null;
  }

  @Override
  public Optional<Document> loadOwned(String ownerId, String documentId, boolean trashed) {
    TrashRow row = mapper.loadOwned(ownerId, documentId, trashed);
    if (row == null) {
      return Optional.empty();
    }
    DocumentContent content = JsonUtils.fromJson(row.contentJson(), DocumentContent.class);
    Document document =
        new Document(
            row.id(),
            row.ownerId(),
            row.title(),
            content,
            row.revision(),
            row.createdAt(),
            row.updatedAt());
    return Optional.of(document);
  }

  @Override
  public List<TrashSummary> listOwned(String ownerId, int limit) {
    return mapper.listOwned(ownerId, limit);
  }

  @Override
  public long countOwned(String ownerId) {
    return mapper.countOwned(ownerId);
  }

  @Override
  public List<TrashSummary> pageOwned(String ownerId, int pageSize, long offset) {
    return mapper.pageOwned(ownerId, pageSize, offset);
  }

  @Override
  public boolean transition(Document changed, long expectedRevision, boolean restoring) {
    return mapper.transition(changed, expectedRevision, restoring) == 1;
  }

  @Override
  public void clearNavigation(String ownerId, String documentId, boolean detachChildren) {
    mapper.clearNavigation(ownerId, documentId, detachChildren);
  }
}
