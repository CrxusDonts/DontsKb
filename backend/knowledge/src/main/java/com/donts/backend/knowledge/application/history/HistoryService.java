package com.donts.backend.knowledge.application.history;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.history.model.DocumentVersion;
import com.donts.backend.knowledge.domain.history.model.DocumentVersionSummary;
import com.donts.backend.knowledge.domain.history.model.HistoryEntry;
import com.donts.backend.knowledge.domain.history.repository.DocumentVersionRepository;
import java.nio.charset.StandardCharsets;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class HistoryService {
  /**
   * 当前文档的公开读取与保存用例，复用归属、CAS及事务历史规则。
   */
  private final DocumentService documents;

  /**
   * 不可变历史快照的只读边界。
   */
  private final DocumentVersionRepository versions;

  public List<DocumentVersionSummary> list(String ownerId, String documentId, int limit) {
    // 先验证当前文档归属，再读取有上限的历史摘要，不能借历史入口绕过权限。
    documents.requireActiveOwned(ownerId, documentId);
    if (limit < 1 || limit > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return versions.listOwned(ownerId, documentId, limit);
  }

  public HistoryPage page(String ownerId, String documentId, int limit, String cursor) {
    documents.requireActiveOwned(ownerId, documentId);
    if (limit < 1 || limit > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Long before = null;
    if (cursor != null) {
      try {
        if (!cursor.matches("[1-9][0-9]{0,18}")) {
          throw new NumberFormatException("Invalid history cursor");
        }
        before = Long.valueOf(cursor);
      } catch (NumberFormatException invalid) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    List<HistoryEntry> found = versions.pageOwned(ownerId, documentId, before, limit + 1);
    String next = found.size() > limit ? Long.toString(found.get(limit).revision()) : null;
    return new HistoryPage(found.subList(0, Math.min(limit, found.size())), next);
  }

  @Transactional
  public HistoryEntry checkpoint(
      String ownerId, String documentId, long baseRevision, String summary) {
    documents.requireActiveOwned(ownerId, documentId);
    String normalized = StringUtils.stripToEmpty(summary);
    if (baseRevision < 1
        || normalized.codePointCount(0, normalized.length()) > 2000
        || normalized.indexOf(0) >= 0
        || !StandardCharsets.UTF_8.newEncoder().canEncode(normalized)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 检查点独立标记当前已存在的快照；行锁检查修订后写标记，不调用正文保存。
    return versions
        .checkpoint(ownerId, documentId, baseRevision, normalized)
        .orElseThrow(() -> new BusinessException(ErrorCode.REVISION_CONFLICT));
  }

  public DocumentVersion get(String ownerId, String documentId, long revision) {
    // 不存在或其他账号的文档统一由当前文档读取返回404，不暴露历史存在性。
    documents.requireActiveOwned(ownerId, documentId);
    if (revision < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return versions
        .findOwned(ownerId, documentId, revision)
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  @Transactional
  public Document restore(String ownerId, String documentId, long revision, long baseRevision) {
    // 1. 先校验当前归属及修订参数；快照SQL还会再次限定owner。
    documents.requireActiveOwned(ownerId, documentId);
    if (revision < 1 || baseRevision < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    DocumentVersion snapshot =
        versions
            .findOwned(ownerId, documentId, revision)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));

    // 2. 按调用方读取的当前修订执行既有保存，生成新修订而非改写旧快照。
    // 当前文档更新和新增历史共同参与本事务，冲突或历史失败必须整体回滚。
    return documents.save(ownerId, documentId, baseRevision, snapshot.title(), snapshot.content());
  }
}
