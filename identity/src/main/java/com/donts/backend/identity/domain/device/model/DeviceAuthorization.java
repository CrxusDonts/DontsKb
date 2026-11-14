package com.donts.backend.identity.domain.device.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;

/**
 * 设备授权挑战，只保存代码摘要，原始设备凭据不写数据库。
 *
 * @param id           请求主键
 * @param deviceHash   设备随机凭据的SHA-256摘要
 * @param userHash     人类确认代码的SHA-256摘要
 * @param displayName  未受信任的设备自报名称
 * @param state        当前状态
 * @param ownerId      决定该请求的可信账号，待授权为空
 * @param createdAt    创建时刻
 * @param expiresAt    挑战失效时刻
 * @param lastPolledAt 上次允许的轮询时刻
 */
public record DeviceAuthorization(
    String id,
    String deviceHash,
    String userHash,
    String displayName,
    DeviceState state,
    String ownerId,
    Instant createdAt,
    Instant expiresAt,
    Instant lastPolledAt) {
  public DeviceAuthorization decide(String actor, DeviceDecisionAction action, Instant now) {
    if (ownerId != null && !ownerId.equals(actor)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (!expiresAt.isAfter(now)) {
      throw new BusinessException(ErrorCode.DEVICE_AUTHORIZATION_EXPIRED);
    }
    DeviceState target =
        switch (action) {
          case ALLOW -> DeviceState.APPROVED;
          case DENY -> DeviceState.DENIED;
        };
    if (state != DeviceState.PENDING) {
      if (state == target) {
        return this;
      }
      throw new BusinessException(ErrorCode.DEVICE_AUTHORIZATION_DECIDED);
    }
    return new DeviceAuthorization(
        id, deviceHash, userHash, displayName, target, actor, createdAt, expiresAt, lastPolledAt);
  }

  public DeviceAuthorization polled(Instant now) {
    return new DeviceAuthorization(
        id, deviceHash, userHash, displayName, state, ownerId, createdAt, expiresAt, now);
  }

  /**
   * 只有未过期且已绑定可信账号的批准请求可以兑换一次。
   */
  public DeviceAuthorization consume(Instant now) {
    if (!expiresAt.isAfter(now)) {
      throw new BusinessException(ErrorCode.DEVICE_AUTHORIZATION_EXPIRED);
    }
    if (state != DeviceState.APPROVED || ownerId == null || ownerId.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return new DeviceAuthorization(
        id,
        deviceHash,
        userHash,
        displayName,
        DeviceState.CONSUMED,
        ownerId,
        createdAt,
        expiresAt,
        now);
  }
}
