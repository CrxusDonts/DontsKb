package com.donts.backend.knowledge.application.document;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import java.time.Clock;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class DocumentService {
  /**
   * 读取文档，按修订条件写入，并保存历史。
   */
  private final DocumentRepository documents;

  /**
   * 创建和保存操作的可控业务时钟。
   */
  private final Clock clock;

  /**
   * 正文图片与文件引用的完整归属及元数据校验，不读取对象存储。
   */
  private final DocumentAssetValidator assetValidator;

  @Transactional
  public Document create(String ownerId, String title, DocumentContent content) {
    // 文档与首个历史快照同事务创建，任一失败都不能对外确认成功。
    Document document = Document.create(ownerId, title, content, clock.instant());
    assetValidator.validateOwned(ownerId, document.content());
    documents.insert(document);
    documents.appendVersion(document);
    return document;
  }

  public Document get(String ownerId, String documentId) {
    return documents
        .findOwned(ownerId, documentId)
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  public void requireActiveOwned(String ownerId, String documentId) {
    if (!documents.existsActiveOwned(ownerId, documentId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  public List<DocumentSummary> list(String ownerId, int limit) {
    if (limit < 1 || limit > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return documents.listOwned(ownerId, limit);
  }

  @Transactional
  public Document save(
      String ownerId, String documentId, long baseRevision, String title, DocumentContent content) {
    // 1. 按可信归属读取当前状态；其他账号的文档与不存在的文档使用同一错误。
    Document current =
        documents
            .findOwned(ownerId, documentId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    Document changed = current.save(baseRevision, title, content, clock.instant());
    assetValidator.validateOwned(ownerId, changed.content());

    // 2. 数据库再次以修订号做条件更新，阻止读取之后发生的并发覆盖。
    if (!documents.update(changed, baseRevision)) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }

    // 3. 同事务记录新修订；历史失败必须向外传播，由事务回滚文档写入。
    documents.appendVersion(changed);
    return changed;
  }
}
