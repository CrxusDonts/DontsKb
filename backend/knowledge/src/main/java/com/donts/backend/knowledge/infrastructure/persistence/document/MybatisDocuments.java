package com.donts.backend.knowledge.infrastructure.persistence.document;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.content.model.ContentAssetReference;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.domain.reference.model.ContentBlock;
import com.donts.backend.knowledge.domain.reference.model.DocumentLink;
import com.donts.backend.knowledge.domain.reference.service.ContentProjection;
import com.donts.backend.knowledge.infrastructure.persistence.content.ContentAssetMapper;
import com.donts.backend.knowledge.infrastructure.persistence.reference.ContentProjectionMapper;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisDocuments implements DocumentRepository {
  // PostgreSQL 单条语句的参数数目有上限。每批都从全篇位置继续编号。
  private static final int PROJECTION_BATCH_SIZE = 1000;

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
    return Optional.ofNullable(row).map(DocumentRow::toDocument);
  }

  @Override
  public boolean existsActiveOwned(String ownerId, String documentId) {
    return mapper.existsActiveOwned(ownerId, documentId);
  }

  @Override
  public boolean anyOwned(String ownerId, Collection<String> documentIds) {
    return !documentIds.isEmpty() && mapper.anyOwned(ownerId, documentIds);
  }

  @Override
  public long countActiveOwned(String ownerId) {
    return mapper.countActiveOwned(ownerId);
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
    if (mapper.insert(row) != 1) {
      throw new IllegalStateException("新文档未写入");
    }
    // 只有新文档插入成功才走此路径。新建时写入首版投影，替换旧集合由修订更新负责。
    insertProjections(document);
  }

  @Override
  public boolean update(Document document, long expectedRevision) {
    DocumentRow row = toRow(document);
    if (mapper.update(row, expectedRevision) != 1) {
      return false;
    }
    contentAssets.deleteCurrent(document.ownerId(), document.id());
    projections.deleteLinks(document.ownerId(), document.id());
    projections.deleteBlocks(document.ownerId(), document.id());
    insertProjections(document);
    return true;
  }

  @Override
  public void appendVersion(Document document) {
    // 同一事务内复制刚写入的修订，移入回收站的版本也必须进入历史。
    if (mapper.appendVersion(document.ownerId(), document.id(), document.revision()) != 1) {
      throw new IllegalStateException("文档当前修订与待追加的历史不一致");
    }
    List<String> assetIds =
        document.content().assetReferences().stream().map(ContentAssetReference::assetId).toList();
    if (!assetIds.isEmpty()) {
      contentAssets.insertVersion(document.ownerId(), document.id(), document.revision(), assetIds);
    }
  }

  private void insertProjections(Document document) {
    List<String> assetIds =
        document.content().assetReferences().stream().map(ContentAssetReference::assetId).toList();
    if (!assetIds.isEmpty()) {
      contentAssets.insertCurrent(document.ownerId(), document.id(), assetIds);
    }
    List<ContentBlock> blocks = ContentProjection.blocks(document.content());
    List<DocumentLink> links = ContentProjection.links(document.content(), blocks);
    for (int start = 0; start < links.size(); start += PROJECTION_BATCH_SIZE) {
      projections.insertLinks(
          document.ownerId(),
          document.id(),
          start,
          links.subList(start, Math.min(start + PROJECTION_BATCH_SIZE, links.size())));
    }
    for (int start = 0; start < blocks.size(); start += PROJECTION_BATCH_SIZE) {
      projections.insertBlocks(
          document.ownerId(),
          document.id(),
          start,
          blocks.subList(start, Math.min(start + PROJECTION_BATCH_SIZE, blocks.size())));
    }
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
