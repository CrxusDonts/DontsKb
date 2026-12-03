package com.donts.backend.agent.infrastructure.persistence.approval;

import com.donts.backend.agent.application.approval.dto.ApprovalSettingsView;
import com.donts.backend.agent.application.approval.port.ApprovalSettingsStore;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalSettingsMapper.OperationRow;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalSettingsMapper.SettingsRow;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/** 基于 MyBatis 的账号默认审批设置存储适配器。 */
@Repository
@RequiredArgsConstructor
public class MybatisApprovalSettingsStore implements ApprovalSettingsStore {
  /** 设置表与操作记录 Mapper。 */
  private final ApprovalSettingsMapper mapper;

  @Override
  public Optional<ApprovalSettingsView> find(String ownerId) {
    SettingsRow row = mapper.find(ownerId);
    if (row == null || row.revision() == 0L) {
      return Optional.empty();
    }
    return Optional.of(
        new ApprovalSettingsView(row.defaultMode(), row.revision(), row.updatedAt()));
  }

  @Override
  public long lock(String ownerId) {
    mapper.initialize(ownerId);
    return mapper.lock(ownerId);
  }

  @Override
  public Optional<ApprovalSettingsView> findOperation(
      String ownerId, String operationId, String fingerprint) {
    OperationRow row = mapper.operation(ownerId, operationId);
    if (row == null) {
      return Optional.empty();
    }
    if (!fingerprint.equals(row.requestFingerprint())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return Optional.of(JsonUtils.fromJson(row.receipt(), ApprovalSettingsView.class));
  }

  @Override
  public ApprovalSettingsView save(String ownerId, long expectedRevision, ApprovalMode mode) {
    if (mapper.save(ownerId, expectedRevision, mode.getCode()) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    SettingsRow row = mapper.find(ownerId);
    return new ApprovalSettingsView(row.defaultMode(), row.revision(), row.updatedAt());
  }

  @Override
  public void recordOperation(
      String ownerId, String operationId, String fingerprint, ApprovalSettingsView receipt) {
    mapper.record(ownerId, operationId, fingerprint, JsonUtils.toJson(receipt));
  }
}
