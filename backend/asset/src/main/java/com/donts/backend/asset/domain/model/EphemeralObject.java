package com.donts.backend.asset.domain.model;

import com.donts.backend.asset.api.TemporaryAssetState;
import java.time.Instant;
import lombok.Builder;

/**
 * 独立临时对象账本，过期不抹去审计。
 * @param asset 冻结的内部元数据，不进入assets表
 * @param operationId 原上传操作
 * @param state 临时存储状态
 * @param expiresAt 固定期限
 * @param expiredOperationId 首次确认过期操作
 * @param expiredAt 删除确认时刻
 */
@Builder(toBuilder = true)
public record EphemeralObject(
    Asset asset,
    String operationId,
    TemporaryAssetState state,
    Instant expiresAt,
    String expiredOperationId,
    Instant expiredAt) {
  public EphemeralObject expired(String operation, Instant now) {
    if (state == TemporaryAssetState.EXPIRED) {
      return this;
    }
    return toBuilder()
        .state(TemporaryAssetState.EXPIRED)
        .expiredOperationId(operation)
        .expiredAt(now)
        .build();
  }
}
