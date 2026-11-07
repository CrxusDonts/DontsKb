package com.donts.backend.knowledge.infrastructure.persistence.contentedit;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.document.model.ContentEditReceipt;
import com.donts.backend.knowledge.domain.document.model.ContentEditResult;
import com.donts.backend.knowledge.domain.document.repository.ContentEditRepository;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisContentEdits implements ContentEditRepository {
  /**
   * 账号/文档/操作唯一键及调用方事务持久化边界。
   */
  private final ContentEditMapper mapper;

  @Override
  public Optional<ContentEditReceipt> find(String ownerId, String documentId, String operationId) {
    return Optional.ofNullable(mapper.find(ownerId, documentId, operationId))
        .map(
            row ->
                new ContentEditReceipt(
                    row.requestHash(),
                    row.digest(),
                    JsonUtils.fromJson(row.resultJson(), ContentEditResult.class)));
  }

  @Override
  public void insert(
      String ownerId, String documentId, String operationId, ContentEditReceipt receipt) {
    mapper.insert(
        ownerId,
        documentId,
        operationId,
        receipt.requestHash(),
        receipt.digest(),
        JsonUtils.toJson(receipt.result()));
  }
}
