package com.donts.backend.asset.infrastructure.persistence.uploadrequest;

import com.donts.backend.asset.infrastructure.persistence.ephemeral.EphemeralRow;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface AssetUploadMapper {
  @Select(
      """
      SELECT r.prepared::text AS asset_json,r.operation_id,'stored' AS state,
        NULL::timestamptz AS expires_at,NULL::varchar AS expired_operation_id,NULL::timestamptz AS expired_at
      FROM asset_upload_requests r
      WHERE r.managed_state='pending' AND r.temporary_area IN ('runs', 'snapshots')
        AND r.temporary_after<=#{now} AND r.temporary_deadline<=#{now}
      ORDER BY r.temporary_after,r.asset_id LIMIT #{limit}
      """)
  List<EphemeralRow> expiredUnpublishedTemporary(Instant now, int limit);

  @Insert(
      """
      INSERT INTO asset_upload_requests(owner_id,operation_id,asset_id,prepared,managed_key,managed_state,temporary_area,temporary_deadline,temporary_after)
      VALUES(#{asset.ownerId},#{operationId},#{asset.id},#{prepared}::jsonb,#{managedKey},#{managedState},#{temporaryArea},#{temporaryDeadline},#{temporaryDeadline})
      ON CONFLICT DO NOTHING
      """)
  void reserve(AssetUploadRequestRow row);

  @Select(
      "SELECT prepared::text FROM asset_upload_requests WHERE owner_id=#{owner} AND operation_id=#{operation} AND managed_state IS DISTINCT FROM 'conflict'")
  String find(String owner, String operation);

  @Update(
      "UPDATE asset_upload_requests SET managed_state=#{state} WHERE owner_id=#{owner} AND operation_id=#{operation}")
  void settle(String owner, String operation, String state);

  @Update(
      "UPDATE asset_upload_requests SET temporary_after=#{retryAt} WHERE owner_id=#{owner} AND operation_id=#{operation} AND managed_state='pending'")
  void defer(String owner, String operation, Instant retryAt);
}
