package com.donts.backend.knowledge.infrastructure.exchange.persistence;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.OwnerLockApi;
import com.donts.backend.knowledge.application.exchange.dto.ImportReceipt;
import com.donts.backend.knowledge.domain.exchange.model.ImportOperation;
import com.donts.backend.knowledge.domain.exchange.repository.ImportRepository;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisImports implements ImportRepository {
  /**
   * 跨模块账号串行化锁作用域。
   */
  private static final String LOCK_SCOPE = "knowledge";

  /**
   * 带owner条件的操作收据存储。
   */
  private final ImportMapper mapper;

  /**
   * 账号存在性与事务级咨询锁契约。
   */
  private final OwnerLockApi ownerLocks;

  @Override
  public boolean lockOwner(String owner) {
    return ownerLocks.lockOwner(LOCK_SCOPE, owner);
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
