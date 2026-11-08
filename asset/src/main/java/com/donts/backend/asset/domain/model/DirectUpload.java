package com.donts.backend.asset.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;

/**
 * 尚未发布或已经确认的上传会话，prepared 始终保存最初的随机对象与预期内容。
 *
 * @param operationId 本人提供的幂等操作标识
 * @param prepared 经过校验且尚未自动发布的附件元数据
 * @param status 上传确认或清理状态
 * @param expiresAt 固定有效期，不随重签延长
 */
public record DirectUpload(
    String operationId, Asset prepared, DirectUploadStatus status, Instant expiresAt) {
  public void requirePending(Instant now) {
    if (status != DirectUploadStatus.PENDING || !expiresAt.isAfter(now)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  public void requireSameInput(Asset candidate) {
    if (!prepared.fileName().equals(candidate.fileName())
        || !prepared.contentType().equals(candidate.contentType())
        || prepared.size() != candidate.size()
        || !prepared.sha256().equals(candidate.sha256())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }
}
