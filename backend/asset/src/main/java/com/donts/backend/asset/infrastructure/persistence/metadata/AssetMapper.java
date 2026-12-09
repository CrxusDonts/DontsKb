package com.donts.backend.asset.infrastructure.persistence.metadata;

import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface AssetMapper {
  @Insert(
      """
      INSERT INTO assets
        (id, owner_id, object_key, file_name, content_type, size_bytes, sha256, state, created_at)
      VALUES
        (#{id}, #{ownerId}, #{objectKey}, #{fileName}, #{contentType}, #{size}, #{sha256},
          #{state}, #{createdAt})
      """)
  int insert(AssetRow row);

  @Insert(
      "INSERT INTO asset_placements(asset_id,owner_id,placement) VALUES(#{id},#{owner},CAST(#{placement} AS jsonb))")
  void placement(String id, String owner, String placement);

  @Insert(
      """
      WITH stored AS (
        INSERT INTO assets(id,owner_id,object_key,file_name,content_type,size_bytes,sha256,state,created_at)
        VALUES(#{asset.id},#{asset.ownerId},#{asset.objectKey},#{asset.fileName},#{asset.contentType},#{asset.size},#{asset.sha256},#{asset.state},#{asset.createdAt})
        RETURNING id,owner_id
      ), placed AS (
        INSERT INTO asset_placements(asset_id,owner_id,placement)
        SELECT id,owner_id,#{placement}::jsonb FROM stored RETURNING asset_id
      )
      UPDATE asset_upload_requests SET managed_state='stored' WHERE asset_id IN (SELECT asset_id FROM placed)
      """)
  void insertPlaced(AssetRow asset, String placement);

  @Select(
      """
      SELECT id, owner_id, object_key, file_name, content_type, size_bytes AS size,
        sha256, state, created_at
      FROM assets WHERE owner_id = #{ownerId} AND id = #{id} AND state = 'stored'
      """)
  AssetRow findOwned(@Param("ownerId") String ownerId, @Param("id") String id);

  @Select(
      """
      SELECT id, owner_id, object_key, file_name, content_type, size_bytes AS size,
        sha256, state, created_at
      FROM assets WHERE owner_id = #{ownerId} AND id = #{id} AND state = 'stored'
      FOR KEY SHARE
      """)
  AssetRow findOwnedForKeyShare(@Param("ownerId") String ownerId, @Param("id") String id);

  @Select(
      """
      <script>
      SELECT id, owner_id, object_key, file_name, content_type, size_bytes AS size,
        sha256, state, created_at
      FROM assets WHERE owner_id = #{ownerId} AND state = 'stored' AND id IN
      <foreach collection="ids" item="id" open="(" separator="," close=")">
        #{id}
      </foreach>
      ORDER BY id
      </script>
      """)
  List<AssetRow> listOwned(@Param("ownerId") String ownerId, @Param("ids") List<String> ids);

  @Select(
      """
      <script>
      SELECT id, owner_id, object_key, file_name, content_type, size_bytes AS size,
        sha256, state, created_at
      FROM assets WHERE owner_id = #{ownerId} AND state = 'stored' AND id IN
      <foreach collection="ids" item="id" open="(" separator="," close=")">
        #{id}
      </foreach>
      ORDER BY id
      FOR KEY SHARE
      </script>
      """)
  List<AssetRow> listOwnedForKeyShare(
      @Param("ownerId") String ownerId, @Param("ids") List<String> ids);

  @Select(
      """
      SELECT id
      FROM public.assets
      WHERE owner_id = #{ownerId} AND id = #{id} AND state = 'stored'
      FOR UPDATE
      """)
  String lockOwnedForUpdate(@Param("ownerId") String ownerId, @Param("id") String id);

  @Delete(
      """
      DELETE FROM public.assets a
      WHERE a.owner_id = #{ownerId}
        AND a.id = #{id}
        AND a.state = 'stored'
        AND NOT EXISTS (
          SELECT 1
          FROM public.asset_placements ap
          WHERE ap.owner_id = a.owner_id AND ap.asset_id = a.id
        )
      """)
  int deleteOwnedIfUnreferenced(@Param("ownerId") String ownerId, @Param("id") String id);
}
