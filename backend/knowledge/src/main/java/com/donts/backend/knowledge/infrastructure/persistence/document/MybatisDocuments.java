package com.donts.backend.knowledge.infrastructure.persistence.document;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.content.model.ContentAssetReference;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.domain.reference.model.ContentBlock;
import com.donts.backend.knowledge.domain.reference.model.DocumentLink;
import com.donts.backend.knowledge.domain.reference.service.ContentProjection;
import com.donts.backend.knowledge.infrastructure.persistence.content.ContentAssetMapper;
import com.donts.backend.knowledge.infrastructure.persistence.reference.ContentProjectionMapper;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisDocuments implements DocumentRepository {
  /**
   * 显式 SQL 负责 JSONB、归属和修订条件，参与应用层事务。
   */
  private final DocumentMapper mapper;

  /**
   * 正文当前资源集合及不可变历史资源引用，与正文写入使用同一事务。
   */
  private final ContentAssetMapper contentAssets;

  /**
   * 块定位与入站链接投影，和正文及资源引用在同一事务替换。
   */
  private final ContentProjectionMapper projections;

  @Override
  public Optional<Document> findOwned(String ownerId, String documentId) {
    DocumentRow row = mapper.findOwned(ownerId, documentId);
    return Optional.ofNullable(row).map(this::toDocument);
  }

  @Override
  public boolean existsActiveOwned(String ownerId, String documentId) {
    return mapper.existsActiveOwned(ownerId, documentId);
  }

  @Override
  public List<DocumentSummary> listOwned(String ownerId, int limit) {
    List<DocumentRow> rows = mapper.listOwned(ownerId, limit);
    return rows.stream()
        .map(
            row ->
                new DocumentSummary(
                    row.getId(), row.getTitle(), row.getRevision(), row.getUpdatedAt()))
        .toList();
  }

  @Override
  public void insert(Document document) {
    DocumentRow row = toRow(document);
    mapper.insert(row);
    replaceCurrentAssets(document);
    replaceProjections(document);
  }

  @Override
  public boolean update(Document document, long expectedRevision) {
    DocumentRow row = toRow(document);
    if (mapper.update(row, expectedRevision) != 1) {
      return false;
    }
    replaceCurrentAssets(document);
    replaceProjections(document);
    return true;
  }

  @Override
  public void appendVersion(Document document) {
    DocumentRow row = toRow(document);
    mapper.appendVersion(row);
    List<String> assetIds =
        document.content().assetReferences().stream().map(ContentAssetReference::assetId).toList();
    if (!assetIds.isEmpty()) {
      contentAssets.insertVersion(document.ownerId(), document.id(), document.revision(), assetIds);
    }
  }

  private void replaceCurrentAssets(Document document) {
    // 只有正文 INSERT 或修订 CAS 成功后才替换当前集合；移除引用不删除历史或字节。
    contentAssets.deleteCurrent(document.ownerId(), document.id());
    List<String> assetIds =
        document.content().assetReferences().stream().map(ContentAssetReference::assetId).toList();
    if (!assetIds.isEmpty()) {
      contentAssets.insertCurrent(document.ownerId(), document.id(), assetIds);
    }
  }

  private void replaceProjections(Document document) {
    projections.deleteLinks(document.ownerId(), document.id());
    projections.deleteBlocks(document.ownerId(), document.id());
    List<DocumentLink> links = ContentProjection.links(document.content());
    for (int start = 0; start < links.size(); start += 1000) {
      projections.insertLinks(
          document.ownerId(),
          document.id(),
          links.subList(start, Math.min(start + 1000, links.size())));
    }
    List<ContentBlock> blocks = ContentProjection.blocks(document.content());
    // PostgreSQL协议最多65535参数，按1000块批量保存大表格，不放大为逐行调用。
    for (int start = 0; start < blocks.size(); start += 1000) {
      projections.insertBlocks(
          document.ownerId(),
          document.id(),
          blocks.subList(start, Math.min(start + 1000, blocks.size())));
    }
  }

  private Document toDocument(DocumentRow row) {
    DocumentContent content = JsonUtils.fromJson(row.getContentJson(), DocumentContent.class);
    return new Document(
        row.getId(),
        row.getOwnerId(),
        row.getTitle(),
        content,
        row.getRevision(),
        row.getCreatedAt(),
        row.getUpdatedAt());
  }

  private DocumentRow toRow(Document document) {
    DocumentRow row = new DocumentRow();
    row.setId(document.id());
    row.setOwnerId(document.ownerId());
    row.setTitle(document.title());
    row.setContentJson(JsonUtils.toJson(document.content()));
    row.setSearchText(document.content().plainText());
    row.setRevision(document.revision());
    row.setCreatedAt(document.createdAt());
    row.setUpdatedAt(document.updatedAt());
    return row;
  }
}
