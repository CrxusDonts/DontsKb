package com.donts.backend.knowledge.domain.tag.repository;

import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import java.util.List;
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

  void replaceDocumentTags(String ownerId, String documentId, List<String> tagIds);

  List<DocumentSummary> listDocuments(String ownerId, String tagId, int limit);
}
