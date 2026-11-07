package com.donts.backend.asset.infrastructure.persistence;

import java.util.List;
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

  @Select(
      """
      SELECT id, owner_id, object_key, file_name, content_type, size_bytes AS size,
        sha256, state, created_at
      FROM assets WHERE owner_id = #{ownerId} AND id = #{id} AND state = 'stored'
      """)
  AssetRow findOwned(@Param("ownerId") String ownerId, @Param("id") String id);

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
}
