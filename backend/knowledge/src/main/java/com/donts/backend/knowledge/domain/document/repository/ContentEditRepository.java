package com.donts.backend.knowledge.domain.document.repository;

import com.donts.backend.knowledge.domain.document.model.ContentEditReceipt;
import java.util.Optional;

/**
 * 回执参与调用方文档事务，按账号/文档/操作号隔离。
 */
public interface ContentEditRepository {
  Optional<ContentEditReceipt> find(String ownerId, String documentId, String operationId);

  void insert(String ownerId, String documentId, String operationId, ContentEditReceipt receipt);
}
