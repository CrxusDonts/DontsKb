package com.donts.backend.knowledge.domain.document.repository;

import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import java.util.List;
import java.util.Optional;

/**
 * 保存文档及修订快照；写操作参与调用方事务。
 */
public interface DocumentRepository {
  Optional<Document> findOwned(String ownerId, String documentId);

  boolean existsActiveOwned(String ownerId, String documentId);

  List<DocumentSummary> listOwned(String ownerId, int limit);

  void insert(Document document);

  boolean update(Document document, long expectedRevision);

  void appendVersion(Document document);
}
