package com.donts.backend.asset.infrastructure.persistence.directupload;

import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface DirectUploadMapper {
  /**
   * 会话持久化投影，预期元数据以不可变 JSON 文本还原。
   */
  String PROJECTION =
      "SELECT owner_id, operation_id, asset_id, prepared::text, status, expires_at, claimed_at "
          + "FROM asset_direct_uploads";

  @Select("SELECT id FROM identity_accounts WHERE id=#{ownerId} FOR UPDATE")
  String lockOwner(String ownerId);

  @Select(PROJECTION + " WHERE owner_id=#{ownerId} AND operation_id=#{operationId}")
  DirectUploadRow findOperation(String ownerId, String operationId);

  @Select(
      "SELECT count(*) FROM asset_direct_uploads "
          + "WHERE owner_id=#{ownerId} AND status='pending' AND expires_at > #{now}")
  int pendingCount(String ownerId, Instant now);

  @Insert(
      "INSERT INTO asset_direct_uploads(owner_id,operation_id,asset_id,prepared,status,expires_at) "
          + "VALUES(#{ownerId},#{operationId},#{assetId},CAST(#{prepared} AS jsonb),#{status},#{expiresAt})")
  int insert(DirectUploadRow row);

  @Select(PROJECTION + " WHERE owner_id=#{ownerId} AND asset_id=#{assetId}")
  DirectUploadRow findOwned(String ownerId, String assetId);

  @Select(PROJECTION + " WHERE owner_id=#{ownerId} AND asset_id=#{assetId} FOR UPDATE")
  DirectUploadRow lockOwned(String ownerId, String assetId);

  @Update(
      "UPDATE asset_direct_uploads SET status='completed' WHERE asset_id=#{assetId} AND status='pending'")
  int complete(String assetId);

  @Select(
      value =
          """
      WITH candidates AS (
        SELECT asset_id FROM asset_direct_uploads
        WHERE (status='pending' AND expires_at < #{cutoff})
           OR (status='deleting' AND claimed_at <= #{retryBefore})
        ORDER BY expires_at, asset_id LIMIT #{limit} FOR UPDATE SKIP LOCKED
      )
      UPDATE asset_direct_uploads AS uploads
      SET status='deleting', claimed_at=#{now}
      FROM candidates WHERE uploads.asset_id=candidates.asset_id
      RETURNING uploads.owner_id, uploads.operation_id, uploads.asset_id,
        uploads.prepared::text, uploads.status, uploads.expires_at, uploads.claimed_at
      """,
      affectData = true)
  List<DirectUploadRow> claimExpired(Instant now, Instant cutoff, Instant retryBefore, int limit);

  @Delete("DELETE FROM asset_direct_uploads WHERE asset_id=#{assetId} AND status='deleting'")
  int removeDeleting(String assetId);
}
