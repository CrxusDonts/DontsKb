package com.donts.backend.asset.domain.repository;

import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.DirectUpload;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface DirectUploads {
  /**
   * 在本人配额锁内查重并保存稳定会话，输入不一致或超额时拒绝。
   */
  DirectUpload reserve(String operationId, Asset candidate, Instant expiresAt, Instant now);

  Optional<DirectUpload> findOwned(String ownerId, String assetId);

  /**
   * 行锁内再次核实有效期并原子发布附件与完成会话，不进行外部存储调用。
   */
  DirectUpload complete(String ownerId, String assetId, Instant now);

  /**
   * 短事务认领过期超过一小时的未完成会话，失败认领在租约失效后重试。
   */
  List<DirectUpload> claimExpired(Instant now, int limit);

  void removeDeleting(String assetId);
}
