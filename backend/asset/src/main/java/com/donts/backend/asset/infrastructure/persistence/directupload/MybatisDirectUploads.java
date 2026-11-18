package com.donts.backend.asset.infrastructure.persistence.directupload;

import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.DirectUpload;
import com.donts.backend.asset.domain.model.DirectUploadStatus;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.asset.domain.repository.DirectUploads;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.OwnerLockApi;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Repository
@RequiredArgsConstructor
public class MybatisDirectUploads implements DirectUploads {
  /**
   * 跨模块账号串行化锁作用域。
   */
  private static final String LOCK_SCOPE = "asset.direct-upload";

  /**
   * 本人配额、幂等记录以及确认和清理的事务行锁。
   */
  private final DirectUploadMapper mapper;

  /**
   * 保存已完成的附件；须与上传会话完成操作处于同一事务。
   */
  private final AssetRepository assets;

  /**
   * 账号存在性与串行化咨询锁契约。
   */
  private final OwnerLockApi ownerLocks;

  /**
   * 获得行锁后重新读取的可信时间，避免锁等待跨过有效期。
   */
  private final Clock clock;

  @Override
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public DirectUpload reserve(String operationId, Asset candidate, Instant expiresAt, Instant now) {
    // 1. 同账号准备串行化，先查重再计数，避免并发越过二十张有效票据限制。
    if (!ownerLocks.lockOwner(LOCK_SCOPE, candidate.ownerId())) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    DirectUploadRow existing = mapper.findOperation(candidate.ownerId(), operationId);
    if (existing != null) {
      DirectUpload upload = toUpload(existing);
      upload.requireSameInput(candidate);
      return upload;
    }
    if (mapper.pendingCount(candidate.ownerId(), clock.instant()) >= 20) {
      throw new BusinessException(ErrorCode.RATE_LIMITED);
    }

    // 2. 在签名之前持久化稳定随机标识、对象键与最初有效期。
    String preparedJson = JsonUtils.toJson(candidate);
    DirectUploadRow row =
        DirectUploadRow.builder()
            .ownerId(candidate.ownerId())
            .operationId(operationId)
            .assetId(candidate.id())
            .prepared(preparedJson)
            .status(DirectUploadStatus.PENDING.getCode())
            .expiresAt(expiresAt)
            .build();
    if (mapper.insert(row) != 1) {
      throw new IllegalStateException("上传票据未完整保存");
    }
    return new DirectUpload(operationId, candidate, DirectUploadStatus.PENDING, expiresAt);
  }

  @Override
  public Optional<DirectUpload> findOwned(String ownerId, String assetId) {
    DirectUploadRow row = mapper.findOwned(ownerId, assetId);
    return Optional.ofNullable(row).map(this::toUpload);
  }

  @Override
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public DirectUpload complete(String ownerId, String assetId, Instant now) {
    // 1. 与清理认领锁定同一行；锁等待结束后必须再次判断期限和状态。
    DirectUploadRow row = mapper.lockOwned(ownerId, assetId);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    DirectUpload upload = toUpload(row);
    if (upload.status() == DirectUploadStatus.COMPLETED) {
      return upload;
    }
    upload.requirePending(clock.instant());

    // 2. 仅在本事务内发布已在事务外验证的不可变内容，失败整体回滚。
    assets.insert(upload.prepared());
    if (mapper.complete(assetId) != 1) {
      throw new IllegalStateException("上传确认未完整保存");
    }
    return new DirectUpload(
        upload.operationId(), upload.prepared(), DirectUploadStatus.COMPLETED, upload.expiresAt());
  }

  @Override
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public List<DirectUpload> claimExpired(Instant now, int limit) {
    // 只认领过期超过一小时的 pending；失败删除使用六十秒租约避免并行反复认领。
    int bounded = Math.clamp(limit, 0, 20);
    List<DirectUploadRow> rows =
        mapper.claimExpired(now, now.minusSeconds(3600), now.minusSeconds(60), bounded);
    return rows.stream().map(this::toUpload).toList();
  }

  @Override
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void removeDeleting(String assetId) {
    mapper.removeDeleting(assetId);
  }

  private DirectUpload toUpload(DirectUploadRow row) {
    String operationId = row.getOperationId();
    Asset prepared = JsonUtils.fromJson(row.getPrepared(), Asset.class);
    DirectUploadStatus status = DirectUploadStatus.fromCode(row.getStatus());
    return new DirectUpload(operationId, prepared, status, row.getExpiresAt());
  }
}
