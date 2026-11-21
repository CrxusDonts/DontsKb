package com.donts.backend.identity.infrastructure.device;

import com.donts.backend.identity.api.OwnerLockApi;
import com.donts.backend.identity.domain.device.model.DeviceAuthorization;
import com.donts.backend.identity.domain.device.model.DeviceSession;
import com.donts.backend.identity.domain.device.model.DeviceState;
import com.donts.backend.identity.domain.device.repository.DeviceAuthorizationRepository;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisDeviceAuthorizations implements DeviceAuthorizationRepository {
  /**
   * 账号存在性与串行化咨询锁契约。
   */
  private static final String LOCK_SCOPE = "identity.device";

  /**
   * 行锁和状态持久化加入当前应用事务，数据库永不存原始设备代码或访问令牌。
   */
  private final DeviceAuthorizationMapper mapper;

  /**
   * 基于事务级咨询锁核验账号并串行化设备授权发放。
   */
  private final OwnerLockApi ownerLocks;

  @Override
  public boolean insertRequest(DeviceAuthorization request) {
    return mapper.insertRequest(request) == 1;
  }

  @Override
  public Optional<DeviceAuthorization> findByUserHash(String hash) {
    DeviceRequestRow row = mapper.findByUserHash(hash);
    return Optional.ofNullable(row).map(this::authorization);
  }

  @Override
  public Optional<DeviceAuthorization> lockByUserHash(String hash) {
    DeviceRequestRow row = mapper.lockByUserHash(hash);
    return Optional.ofNullable(row).map(this::authorization);
  }

  @Override
  public Optional<DeviceAuthorization> lockByDeviceHash(String hash) {
    DeviceRequestRow row = mapper.lockByDeviceHash(hash);
    return Optional.ofNullable(row).map(this::authorization);
  }

  @Override
  public void saveRequest(DeviceAuthorization request) {
    mapper.saveRequest(request);
  }

  @Override
  public boolean lockOwner(String ownerId) {
    return ownerLocks.lockOwner(LOCK_SCOPE, ownerId);
  }

  @Override
  public long activeSessions(String ownerId, Instant now) {
    return mapper.activeSessions(ownerId, now);
  }

  @Override
  public void insertSession(DeviceSession session) {
    mapper.insertSession(session);
  }

  @Override
  public long countOwnedSessions(String ownerId) {
    return mapper.countOwnedSessions(ownerId);
  }

  @Override
  public List<DeviceSession> listOwnedSessions(String ownerId, int pageSize, long offset) {
    return mapper.listOwnedSessions(ownerId, pageSize, offset);
  }

  @Override
  public Optional<DeviceSession> lockOwnedSession(String ownerId, String id) {
    DeviceSession session = mapper.lockOwnedSession(ownerId, id);
    return Optional.ofNullable(session);
  }

  @Override
  public void revokeSession(String ownerId, String id, Instant now) {
    mapper.revokeSession(ownerId, id, now);
  }

  @Override
  public boolean extendSessionExpiry(String ownerId, String id, Instant expiresAt) {
    return mapper.extendSessionExpiry(ownerId, id, expiresAt) == 1;
  }

  private DeviceAuthorization authorization(DeviceRequestRow row) {
    return new DeviceAuthorization(
        row.id(),
        row.deviceHash(),
        row.userHash(),
        row.displayName(),
        DeviceState.fromCode(row.state()),
        row.ownerId(),
        row.createdAt(),
        row.expiresAt(),
        row.lastPolledAt());
  }
}
