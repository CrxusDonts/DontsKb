package com.donts.backend.knowledge.application;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.application.document.CreateDocumentCommand;
import com.donts.backend.knowledge.application.document.DocumentCreationService;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.exchange.batch.KnowledgeExportService;
import com.donts.backend.knowledge.application.exchange.batch.KnowledgeImportService;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownExportResult;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportPlan;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.application.exchange.port.MarkdownCodec;
import com.donts.backend.knowledge.application.history.HistoryService;
import com.donts.backend.knowledge.application.tag.TagService;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.history.model.DocumentVersion;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.infrastructure.persistence.reference.KnowledgeReferences;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class KnowledgeFacade implements KnowledgeApi {
  /**
   * 对外批量页面关联的归属查询与行锁。
   */
  private final KnowledgeReferences references;

  /**
   * 当前正文完整读取与CAS保存入口。
   */
  private final DocumentService documents;

  /**
   * 对外创建继续使用相同幂等确认及页面树事务。
   */
  private final DocumentCreationService creations;

  /**
   * 生成供其他业务使用的真实标签快照。
   */
  private final TagService tags;

  /**
   * 离线交换复用相同的成熟Markdown转换器。
   */
  private final MarkdownCodec markdown;

  /**
   * 跨文档一致导出快照。
   */
  private final KnowledgeExportService exports;

  /**
   * 单事务批量新建及原生投影。
   */
  private final KnowledgeImportService imports;

  private final HistoryService history;

  @Override
  public MarkdownConversion parseMarkdown(String input, List<AssetView> metadata) {
    MarkdownImportPlan plan = markdown.prepare(input);
    if (metadata == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    // 一批离线文件共享元数据；每篇转换只接收其真实AST要求的精确子集。
    Map<String, AssetView> available = new HashMap<>();
    for (AssetView asset : metadata) {
      if (asset == null || available.putIfAbsent(asset.id(), asset) != null) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
    }
    List<AssetView> selected = new ArrayList<>();
    for (String id : plan.assetIds()) {
      AssetView asset = available.get(id);
      if (asset == null) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
      selected.add(asset);
    }
    MarkdownImportResult result = plan.resolve(selected);
    List<ConversionWarning> warnings =
        result.warnings().stream()
            .map(warning -> new ConversionWarning(warning.code(), warning.desc()))
            .toList();
    return new MarkdownConversion(result.content(), warnings);
  }

  @Override
  public MarkdownText renderMarkdown(DocumentContent content) {
    MarkdownExportResult result = markdown.render(content);
    List<ConversionWarning> warnings =
        result.warnings().stream()
            .map(warning -> new ConversionWarning(warning.code(), warning.desc()))
            .toList();
    return new MarkdownText(result.markdown(), warnings);
  }

  @Override
  public List<ExportDocument> readExportSnapshot(
      String ownerId, List<String> ids, boolean descendants) {
    return exports.read(ownerId, ids, descendants);
  }

  @Override
  public List<DocumentSnapshot> importDocuments(String ownerId, List<ImportDocument> batch) {
    return imports.create(ownerId, batch);
  }

  @Override
  public List<DocumentReference> listOwnedDocuments(String ownerId, List<String> ids) {
    return references.listOwnedDocuments(ownerId, ids);
  }

  @Override
  @Transactional(propagation = Propagation.MANDATORY)
  public List<DocumentReference> requireActiveDocuments(String ownerId, List<String> ids) {
    return references.requireActiveDocuments(ownerId, ids);
  }

  @Override
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public DocumentSnapshot readSnapshot(String ownerId, String documentId) {
    Document document = documents.get(ownerId, documentId);
    return snapshot(ownerId, document);
  }

  @Override
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public DocumentRevisionSnapshot readRevision(String ownerId, String documentId, long revision) {
    if (revision == 0) {
      Document document = documents.get(ownerId, documentId);
      return new DocumentRevisionSnapshot(
          document.id(), document.title(), document.content(), document.revision());
    }
    DocumentVersion version = history.get(ownerId, documentId, revision);
    return new DocumentRevisionSnapshot(
        version.documentId(), version.title(), version.content(), version.revision());
  }

  @Override
  @Transactional
  public DocumentSnapshot createDocument(
      String ownerId,
      String operationId,
      String title,
      DocumentContent content,
      String parentId,
      Integer position) {
    CreateDocumentCommand command =
        new CreateDocumentCommand(title, content, operationId, parentId, position);
    Document created = creations.create(ownerId, command);
    return DocumentSnapshot.builder()
        .id(created.id())
        .title(created.title())
        .content(created.content())
        .revision(created.revision())
        .updatedAt(created.updatedAt())
        .tags(List.of())
        .build();
  }

  @Override
  @Transactional
  public DocumentSnapshot saveDocument(
      String ownerId, String documentId, long baseRevision, String title, DocumentContent content) {
    Document saved = documents.save(ownerId, documentId, baseRevision, title, content);
    return snapshot(ownerId, saved);
  }

  private DocumentSnapshot snapshot(String ownerId, Document document) {
    List<Tag> documentTags = tags.listDocumentTags(ownerId, document.id());
    List<TagReference> selected =
        documentTags.stream().map(tag -> new TagReference(tag.id(), tag.name())).toList();
    return DocumentSnapshot.builder()
        .id(document.id())
        .title(document.title())
        .content(document.content())
        .revision(document.revision())
        .updatedAt(document.updatedAt())
        .tags(selected)
        .build();
  }
}
