package com.donts.backend.identity.infrastructure.device;

import com.donts.backend.identity.domain.device.model.DeviceAuthorization;
import com.donts.backend.identity.domain.device.model.DeviceSession;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
public interface DeviceAuthorizationMapper {
  @Insert(
      """
      INSERT INTO identity_device_authorizations
        (id, device_hash, user_hash, display_name, state, owner_id, created_at, expires_at, last_polled_at)
      VALUES (#{id}, #{deviceHash}, #{userHash}, #{displayName}, #{state.code}, #{ownerId},
        #{createdAt}, #{expiresAt}, #{lastPolledAt}) ON CONFLICT DO NOTHING
      """)
  int insertRequest(DeviceAuthorization request);

  @Select(
      """
      SELECT id, device_hash, user_hash, display_name, state, owner_id, created_at, expires_at, last_polled_at
      FROM identity_device_authorizations WHERE user_hash = #{hash}
      """)
  DeviceRequestRow findByUserHash(@Param("hash") String hash);

  @Select(
      """
      SELECT id, device_hash, user_hash, display_name, state, owner_id, created_at, expires_at, last_polled_at
      FROM identity_device_authorizations WHERE user_hash = #{hash} FOR UPDATE
      """)
  DeviceRequestRow lockByUserHash(@Param("hash") String hash);

  @Select(
      """
      SELECT id, device_hash, user_hash, display_name, state, owner_id, created_at, expires_at, last_polled_at
      FROM identity_device_authorizations WHERE device_hash = #{hash} FOR UPDATE
      """)
  DeviceRequestRow lockByDeviceHash(@Param("hash") String hash);

  @Update(
      """
      UPDATE identity_device_authorizations SET state = #{state.code}, owner_id = #{ownerId},
        last_polled_at = #{lastPolledAt} WHERE id = #{id}
      """)
  void saveRequest(DeviceAuthorization request);

  @Select(
      """
      SELECT count(*) FROM identity_device_sessions
      WHERE owner_id = #{ownerId} AND revoked_at IS NULL AND expires_at > #{now}
      """)
  long activeSessions(@Param("ownerId") String ownerId, @Param("now") Instant now);

  @Insert(
      """
      INSERT INTO identity_device_sessions(id, owner_id, client_name, created_at, expires_at, revoked_at)
      VALUES (#{id}, #{ownerId}, #{clientName}, #{createdAt}, #{expiresAt}, #{revokedAt})
      """)
  void insertSession(DeviceSession session);

  @Select("SELECT count(*) FROM identity_device_sessions WHERE owner_id = #{ownerId}")
  long countOwnedSessions(@Param("ownerId") String ownerId);

  @Select(
      """
      SELECT id, owner_id, client_name, created_at, expires_at, revoked_at
      FROM identity_device_sessions WHERE owner_id = #{ownerId}
      ORDER BY created_at DESC, id ASC LIMIT #{pageSize} OFFSET #{offset}
      """)
  List<DeviceSession> listOwnedSessions(
      @Param("ownerId") String ownerId,
      @Param("pageSize") int pageSize,
      @Param("offset") long offset);

  @Select(
      """
      SELECT id, owner_id, client_name, created_at, expires_at, revoked_at
      FROM identity_device_sessions WHERE owner_id = #{ownerId} AND id = #{id} FOR UPDATE
      """)
  DeviceSession lockOwnedSession(@Param("ownerId") String ownerId, @Param("id") String id);

  @Update(
      """
      UPDATE identity_device_sessions SET revoked_at = #{now}
      WHERE owner_id = #{ownerId} AND id = #{id} AND revoked_at IS NULL
      """)
  void revokeSession(
      @Param("ownerId") String ownerId, @Param("id") String id, @Param("now") Instant now);

  @Update(
      """
      UPDATE identity_device_sessions SET expires_at = #{expiresAt}
      WHERE owner_id = #{ownerId} AND id = #{id} AND revoked_at IS NULL AND expires_at < #{expiresAt}
      """)
  int extendSessionExpiry(
      @Param("ownerId") String ownerId,
      @Param("id") String id,
      @Param("expiresAt") Instant expiresAt);
}
