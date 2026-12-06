package com.donts.backend.agent.infrastructure.persistence.embedding;

import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsRecord;
import com.donts.backend.agent.application.embedding.port.EmbeddingSettingsStore;
import com.donts.backend.identity.api.OwnerLockApi;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/** 基于 MyBatis 的语义检索配置存储实现。 */
@Repository
@RequiredArgsConstructor
public class MybatisEmbeddingSettingsStore implements EmbeddingSettingsStore {
  /** 账号级咨询锁作用域。 */
  private static final String LOCK_SCOPE = "agent.embedding";

  /** 语义检索配置表 Mapper。 */
  private final EmbeddingSettingsMapper mapper;

  /** 账号级咨询锁契约。 */
  private final OwnerLockApi ownerLocks;

  @Override
  public boolean lockOwner(String ownerId) {
    if (ownerLocks == null) {
      return true;
    }
    return ownerLocks.lockOwner(LOCK_SCOPE, ownerId);
  }

  @Override
  public Optional<EmbeddingSettingsRecord> find(String ownerId) {
    return Optional.ofNullable(mapper.find(ownerId));
  }

  @Override
  public List<String> listEnabledOwners() {
    return mapper.listEnabledOwners();
  }

  @Override
  public boolean isProviderInUse(String ownerId, String providerId) {
    return mapper.countActiveProviderUsage(ownerId, providerId) > 0;
  }

  @Override
  public void initialize(String ownerId) {
    mapper.initialize(ownerId);
  }

  @Override
  public int update(
      String ownerId,
      long baseRevision,
      boolean enabled,
      String providerId,
      String modelName,
      Integer dimensions) {
    return mapper.update(ownerId, baseRevision, enabled, providerId, modelName, dimensions);
  }

  @Override
  public Optional<String> operationReceipt(String ownerId, String operationId, String fingerprint) {
    return Optional.ofNullable(mapper.operationReceipt(ownerId, operationId, fingerprint));
  }

  @Override
  public boolean operationUsed(String ownerId, String operationId) {
    return mapper.countOperation(ownerId, operationId) > 0;
  }

  @Override
  public void recordOperation(
      String ownerId, String operationId, String fingerprint, String receiptJson) {
    mapper.recordOperation(ownerId, operationId, fingerprint, receiptJson);
  }
}
