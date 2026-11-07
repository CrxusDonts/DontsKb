package com.donts.backend.knowledge.infrastructure.persistence.attachment;

import com.donts.backend.knowledge.domain.attachment.model.DocumentAttachment;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface DocumentAttachmentMapper {
  @Select("SELECT id FROM identity_accounts WHERE id = #{ownerId} FOR NO KEY UPDATE")
  String lockOwner(@Param("ownerId") String ownerId);

  @Select(
      """
      SELECT asset_id FROM knowledge_document_attachments
      WHERE owner_id = #{ownerId} AND document_id = #{documentId}
      ORDER BY created_at, asset_id LIMIT #{limit}
      """)
  List<String> listAssetIds(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("limit") int limit);

  @Insert(
      """
      INSERT INTO knowledge_document_attachments (owner_id, document_id, asset_id, created_at)
      VALUES (#{ownerId}, #{documentId}, #{assetId}, #{createdAt})
      ON CONFLICT (document_id, asset_id) DO NOTHING
      """)
  int bind(DocumentAttachment attachment);

  @Delete(
      """
      DELETE FROM knowledge_document_attachments
      WHERE owner_id = #{ownerId} AND document_id = #{documentId} AND asset_id = #{assetId}
      """)
  int unbind(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("assetId") String assetId);
}
