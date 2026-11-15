package com.donts.backend.knowledge.infrastructure.persistence.contentedit;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.document.model.ContentEditReceipt;
import com.donts.backend.knowledge.domain.document.model.ContentEditResult;
import com.donts.backend.knowledge.domain.document.repository.ContentEditRepository;
import com.donts.backend.knowledge.infrastructure.persistence.contentedit.ContentEditMapper.StoredEdit;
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
    StoredEdit row = mapper.find(ownerId, documentId, operationId);
    if (row == null) {
      return Optional.empty();
    }
    ContentEditResult result = JsonUtils.fromJson(row.resultJson(), ContentEditResult.class);
    ContentEditReceipt receipt = new ContentEditReceipt(row.requestHash(), row.digest(), result);
    return Optional.of(receipt);
  }

  @Override
  public void insert(
      String ownerId, String documentId, String operationId, ContentEditReceipt receipt) {
    String resultJson = JsonUtils.toJson(receipt.result());
    mapper.insert(
        ownerId, documentId, operationId, receipt.requestHash(), receipt.digest(), resultJson);
  }
}
