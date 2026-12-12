package com.donts.backend.knowledge.infrastructure.exchange.persistence;

import com.donts.backend.knowledge.domain.attachment.model.DocumentAttachment;
import com.donts.backend.knowledge.infrastructure.persistence.document.DocumentRow;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import org.apache.ibatis.annotations.*;

/** 正文和两个一对多集合分开读取，避免重复传输正文或产生标签与附件的笛卡尔积。 */
@Mapper
public interface ExportMapper {
  @Select(
      """
      <script>
      SELECT id, owner_id, title, content::text AS content_json, revision, created_at, updated_at
      FROM knowledge_documents
      WHERE owner_id = #{ownerId} AND trashed_at IS NULL AND id IN
      <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
      </script>
      """)
  List<DocumentRow> documents(@Param("ownerId") String ownerId, @Param("ids") Set<String> ids);

  @Select(
      """
      <script>
      SELECT dt.document_id, t.id, t.name, t.created_at
      FROM knowledge_document_tags dt
      JOIN knowledge_tags t ON t.id = dt.tag_id AND t.owner_id = dt.owner_id
      JOIN knowledge_documents d ON d.id = dt.document_id AND d.owner_id = dt.owner_id
      WHERE dt.owner_id = #{ownerId} AND d.trashed_at IS NULL AND dt.document_id IN
      <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
      ORDER BY dt.document_id, lower(t.name), t.id
      </script>
      """)
  List<TagRow> tags(@Param("ownerId") String ownerId, @Param("ids") Set<String> ids);

  @Select(
      """
      <script>
      SELECT d.owner_id, d.id AS document_id, a.asset_id, a.created_at
      FROM knowledge_documents d
      JOIN LATERAL (
        SELECT asset_id, created_at FROM knowledge_document_attachments
        WHERE owner_id = d.owner_id AND document_id = d.id
        ORDER BY created_at, asset_id LIMIT #{limit}
      ) a ON TRUE
      WHERE d.owner_id = #{ownerId} AND d.trashed_at IS NULL AND d.id IN
      <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
      ORDER BY d.id, a.created_at, a.asset_id
      </script>
      """)
  List<DocumentAttachment> attachments(
      @Param("ownerId") String ownerId, @Param("ids") Set<String> ids, @Param("limit") int limit);

  record TagRow(String documentId, String id, String name, Instant createdAt) {}
}
