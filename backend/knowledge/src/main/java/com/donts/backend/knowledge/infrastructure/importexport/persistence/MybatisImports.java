package com.donts.backend.knowledge.infrastructure.importexport.persistence;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.application.importexport.dto.ImportReceipt;
import com.donts.backend.knowledge.domain.importexport.model.ImportOperation;
import com.donts.backend.knowledge.domain.importexport.repository.ImportRepository;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisImports implements ImportRepository {
  /**
   * 带owner条件的操作收据存储。
   */
  private final ImportMapper mapper;

  @Override
  public boolean lockOwner(String owner) {
    return mapper.lockOwner(owner) != null;
  }

  @Override
  public Optional<ImportOperation> find(String owner, String id) {
    String payload = mapper.find(owner, id);
    if (payload == null) {
      return Optional.empty();
    }
    ImportReceipt receipt = JsonUtils.fromJson(payload, ImportReceipt.class);
    ImportOperation operation = receipt.toOperation();
    return Optional.of(operation);
  }

  @Override
  public void insert(String owner, ImportOperation operation) {
    ImportReceipt receipt = ImportReceipt.from(operation);
    String payload = JsonUtils.toJson(receipt);
    if (mapper.insert(owner, operation.operationId(), payload) != 1) {
      throw new IllegalStateException("Import operation insert failed");
    }
  }

  @Override
  public void update(String owner, ImportOperation operation) {
    ImportReceipt receipt = ImportReceipt.from(operation);
    String payload = JsonUtils.toJson(receipt);
    if (mapper.update(owner, operation.operationId(), payload) != 1) {
      throw new IllegalStateException("Import operation update failed");
    }
  }
}
