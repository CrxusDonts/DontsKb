package com.donts.backend.knowledge.infrastructure.persistence.creation;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.document.model.CreationReceipt;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.CreationRepository;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisCreations implements CreationRepository {
  /**
   * 数据库归属唯一约束与原始确认的持久化入口。
   */
  private final CreationMapper mapper;

  @Override
  public Optional<CreationReceipt> findOwned(String ownerId, String operationId) {
    return Optional.ofNullable(mapper.findOwned(ownerId, operationId))
        .map(
            row ->
                new CreationReceipt(
                    row.getRequestHash(),
                    JsonUtils.fromJson(row.getReceiptJson(), Document.class)));
  }

  @Override
  public void insert(String ownerId, String operationId, CreationReceipt receipt) {
    CreationRow row = new CreationRow();
    row.setOwnerId(ownerId);
    row.setOperationId(operationId);
    row.setRequestHash(receipt.requestHash());
    row.setDocumentId(receipt.document().id());
    row.setReceiptJson(JsonUtils.toJson(receipt.document()));
    mapper.insert(row);
  }
}
