package com.donts.backend.identity.domain.device.repository;

import com.donts.backend.identity.domain.device.model.DeviceAuthorization;
import com.donts.backend.identity.domain.device.model.DeviceSession;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface DeviceAuthorizationRepository {
  boolean insertRequest(DeviceAuthorization request);

  Optional<DeviceAuthorization> findByUserHash(String hash);

  Optional<DeviceAuthorization> lockByUserHash(String hash);

  Optional<DeviceAuthorization> lockByDeviceHash(String hash);

  void saveRequest(DeviceAuthorization request);

  boolean lockOwner(String ownerId);

  long activeSessions(String ownerId, Instant now);

  void insertSession(DeviceSession session);

  long countOwnedSessions(String ownerId);

  List<DeviceSession> listOwnedSessions(String ownerId, int pageSize, long offset);

  Optional<DeviceSession> lockOwnedSession(String ownerId, String id);

  void revokeSession(String ownerId, String id, Instant now);

  boolean extendSessionExpiry(String ownerId, String id, Instant expiresAt);
}
