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
    return payload == null
        ? Optional.empty()
        : Optional.of(JsonUtils.fromJson(payload, ImportReceipt.class).toOperation());
  }

  @Override
  public void insert(String owner, ImportOperation operation) {
    if (mapper.insert(
            owner, operation.operationId(), JsonUtils.toJson(ImportReceipt.from(operation)))
        != 1) {
      throw new IllegalStateException("Import operation insert failed");
    }
  }

  @Override
  public void update(String owner, ImportOperation operation) {
    if (mapper.update(
            owner, operation.operationId(), JsonUtils.toJson(ImportReceipt.from(operation)))
        != 1) {
      throw new IllegalStateException("Import operation update failed");
    }
  }
}
