package com.donts.backend.knowledge.infrastructure.persistence.content;

import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * 当前与不可变历史的正文资源引用，所有操作参与文档调用方事务。
 */
@Mapper
public interface ContentAssetMapper {
  @Delete(
      """
      DELETE FROM knowledge_document_content_assets
      WHERE owner_id = #{ownerId} AND document_id = #{documentId}
      """)
  int deleteCurrent(@Param("ownerId") String ownerId, @Param("documentId") String documentId);

  @Insert(
      """
      <script>
      INSERT INTO knowledge_document_content_assets (owner_id, document_id, asset_id, position)
      VALUES
      <foreach collection="assetIds" item="assetId" index="position" separator=",">
        (#{ownerId}, #{documentId}, #{assetId}, #{position})
      </foreach>
      </script>
      """)
  int insertCurrent(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("assetIds") List<String> assetIds);

  @Insert(
      """
      <script>
      INSERT INTO knowledge_document_version_assets (owner_id, document_id, revision, asset_id)
      VALUES
      <foreach collection="assetIds" item="assetId" separator=",">
        (#{ownerId}, #{documentId}, #{revision}, #{assetId})
      </foreach>
      </script>
      """)
  int insertVersion(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("revision") long revision,
      @Param("assetIds") List<String> assetIds);
}
