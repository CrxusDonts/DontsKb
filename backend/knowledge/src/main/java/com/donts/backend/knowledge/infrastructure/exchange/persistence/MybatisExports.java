package com.donts.backend.knowledge.infrastructure.exchange.persistence;

import com.donts.backend.knowledge.domain.attachment.model.DocumentAttachment;
import com.donts.backend.knowledge.domain.exchange.model.ExportPage;
import com.donts.backend.knowledge.domain.exchange.repository.ExportRepository;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.infrastructure.persistence.document.DocumentRow;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisExports implements ExportRepository {
  /** 三组查询共用调用方的快照，所有查询都限定归属与活动状态。 */
  private final ExportMapper mapper;

  @Override
  public Map<String, ExportPage> readOwned(String ownerId, Set<String> documentIds) {
    if (documentIds.isEmpty()) {
      return Map.of();
    }
    Map<String, List<Tag>> tags = new HashMap<>();
    for (ExportMapper.TagRow row : mapper.tags(ownerId, documentIds)) {
      Tag tag = new Tag(row.id(), ownerId, row.name(), row.createdAt());
      tags.computeIfAbsent(row.documentId(), ignored -> new ArrayList<>()).add(tag);
    }
    Map<String, List<String>> attachments = new HashMap<>();
    for (DocumentAttachment link :
        mapper.attachments(ownerId, documentIds, DocumentAttachment.MAX_ATTACHMENTS + 1)) {
      attachments
          .computeIfAbsent(link.documentId(), ignored -> new ArrayList<>())
          .add(link.assetId());
    }
    Map<String, ExportPage> pages = HashMap.newHashMap(documentIds.size());
    for (DocumentRow row : mapper.documents(ownerId, documentIds)) {
      String id = row.getId();
      ExportPage page =
          new ExportPage(
              row.toDocument(),
              tags.getOrDefault(id, List.of()),
              attachments.getOrDefault(id, List.of()));
      pages.put(id, page);
    }
    return pages;
  }
}
