package com.donts.backend.knowledge.domain.tag.repository;

import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

public interface TagRepository {
  boolean lockOwner(String ownerId);

  List<Tag> listOwned(String ownerId, int limit);

  Optional<Tag> findOwned(String ownerId, String tagId);

  Optional<Tag> findOwnedByName(String ownerId, String name);

  void insert(Tag tag);

  void rename(Tag tag);

  void deleteOwned(String ownerId, String tagId);

  List<Tag> listDocumentTags(String ownerId, String documentId);

  List<Tag> findOwnedByIds(String ownerId, List<String> tagIds);

  /** 只用于同一事务刚插入的页面，按名称复用账号已有标签。 */
  void attachToNewDocuments(
      String ownerId, Map<String, List<String>> namesByDocument, Instant createdAt);

  void replaceDocumentTags(String ownerId, String documentId, List<String> tagIds);

  List<DocumentSummary> listDocuments(String ownerId, String tagId, int limit);
}
