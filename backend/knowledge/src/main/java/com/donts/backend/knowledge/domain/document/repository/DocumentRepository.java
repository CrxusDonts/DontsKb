package com.donts.backend.knowledge.domain.document.repository;

import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

/**
 * 保存文档及修订快照；写操作参与调用方事务。
 */
public interface DocumentRepository {
  Optional<Document> findOwned(String ownerId, String documentId);

  boolean existsActiveOwned(String ownerId, String documentId);

  /** 批量新建的标识不得与本账号已有页面（含回收站）重叠。 */
  boolean anyOwned(String ownerId, Collection<String> documentIds);

  long countActiveOwned(String ownerId);

  List<DocumentSummary> listOwned(String ownerId, int limit);

  void insert(Document document);

  boolean update(Document document, long expectedRevision);

  /** 在当前事务内为刚写入的同一修订追加历史及资源引用。 */
  void appendVersion(Document document);
}
