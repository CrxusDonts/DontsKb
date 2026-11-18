package com.donts.backend.asset.infrastructure.persistence.ephemeral;

import com.donts.backend.asset.domain.model.EphemeralObject;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
public interface EphemeralMapper {
  @Select(
      """
      <script>
      SELECT id FROM asset_ephemeral_objects
      WHERE owner_id = #{owner} AND state = 'stored' AND expires_at &gt; #{now} AND id IN
      <foreach collection="ids" item="id" open="(" separator="," close=")">
        #{id}
      </foreach>
      </script>
      """)
  List<String> filterStoredIds(
      @Param("owner") String owner,
      @Param("ids") Collection<String> ids,
      @Param("now") Instant now);

  /** 单次查询返回完整有界行；snapshot由所属用例检查活动引用后清理。 */
  @Select(
      """
      SELECT json_build_object('id',id,'ownerId',owner_id,'objectKey',object_key,'fileName',file_name,'contentType',content_type,
        'size',size_bytes,'sha256',sha256,'state','STORED','createdAt',created_at)::text AS asset_json,
        operation_id,state,expires_at,expired_operation_id,expired_at FROM asset_ephemeral_objects
      WHERE state='stored' AND split_part(object_key,'/',7)='runs'
        AND GREATEST(expires_at,COALESCE(cleanup_after,expires_at))<=#{now}
      ORDER BY GREATEST(expires_at,COALESCE(cleanup_after,expires_at)),id LIMIT #{limit}
      """)
  List<EphemeralRow> expiredRows(Instant now, int limit);

  @Insert(
      """
      WITH inserted AS (
        INSERT INTO asset_ephemeral_objects(id,owner_id,operation_id,object_key,file_name,content_type,state,size_bytes,sha256,created_at,expires_at)
        VALUES(#{asset.id},#{asset.ownerId},#{operationId},#{asset.objectKey},#{asset.fileName},#{asset.contentType},#{state.code},#{asset.size},#{asset.sha256},#{asset.createdAt},#{expiresAt})
        ON CONFLICT(id) DO NOTHING RETURNING id,state
      ), registered AS (
        SELECT id,state FROM inserted UNION ALL
        SELECT id,state FROM asset_ephemeral_objects WHERE id=#{asset.id} AND owner_id=#{asset.ownerId} AND object_key=#{asset.objectKey}
      )
      UPDATE asset_upload_requests SET managed_state=(SELECT state FROM registered LIMIT 1)
      WHERE asset_id=#{asset.id} AND EXISTS(SELECT 1 FROM registered)
      """)
  void publish(EphemeralObject row);

  @Select(
      """
      SELECT json_build_object('id',id,'ownerId',owner_id,'objectKey',object_key,'fileName',file_name,'contentType',content_type,
        'size',size_bytes,'sha256',sha256,'state','STORED','createdAt',created_at)::text AS asset_json,
        operation_id,state,expires_at,expired_operation_id,expired_at FROM asset_ephemeral_objects WHERE owner_id=#{owner} AND id=#{id}
      """)
  EphemeralRow find(String owner, String id);

  @Insert(
      "INSERT INTO asset_ephemeral_expirations(owner_id,operation_id,temporary_id) VALUES(#{owner},#{operation},#{id}) ON CONFLICT(owner_id,operation_id) DO NOTHING")
  void reserve(String owner, String operation, String id);

  @Select(
      "SELECT temporary_id FROM asset_ephemeral_expirations WHERE owner_id=#{owner} AND operation_id=#{operation}")
  String expiration(String owner, String operation);

  @Update(
      """
      WITH expired AS (
        UPDATE asset_ephemeral_objects SET state='expired',expired_operation_id=#{operation},expired_at=#{now}
        WHERE owner_id=#{owner} AND id=#{id} AND state='stored' RETURNING id
      ) UPDATE asset_upload_requests SET managed_state='expired' WHERE asset_id IN (SELECT id FROM expired)
      """)
  void expired(String owner, String id, String operation, Instant now);

  @Update(
      "UPDATE asset_ephemeral_objects SET cleanup_after=#{retryAt} WHERE owner_id=#{owner} AND id=#{id} AND state='stored'")
  void deferExpiration(String owner, String id, Instant retryAt);
}
