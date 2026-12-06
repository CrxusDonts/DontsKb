package com.donts.backend.knowledge.infrastructure.persistence.history;

import com.donts.backend.knowledge.domain.history.model.DocumentVersionSummary;
import com.donts.backend.knowledge.domain.history.model.HistoryEntry;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface HistoryMapper {
  @Select(
      """
      SELECT revision, title, saved_at FROM knowledge_document_versions
      WHERE owner_id = #{ownerId} AND document_id = #{documentId}
      ORDER BY revision DESC LIMIT #{limit}
      """)
  List<DocumentVersionSummary> listOwned(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("limit") int limit);

  @Select(
      """
      <script>
      SELECT revision, title, saved_at, (content->>'schemaVersion')::integer AS content_schema_version,
        checkpoint_created_at AS checkpointed_at, checkpoint_summary AS summary
      FROM knowledge_document_versions
      WHERE owner_id = #{ownerId} AND document_id = #{documentId}
      <if test="before != null">AND revision &lt;= #{before}</if>
      ORDER BY revision DESC LIMIT #{limit}
      </script>
      """)
  List<HistoryEntry> pageOwned(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("before") Long before,
      @Param("limit") int limit);

  @Select(
      """
      SELECT revision FROM knowledge_documents
      WHERE owner_id = #{ownerId} AND id = #{documentId} AND trashed_at IS NULL FOR UPDATE
      """)
  Long lockCurrentRevision(
      @Param("ownerId") String ownerId, @Param("documentId") String documentId);

  @Update(
      """
      UPDATE knowledge_document_versions
      SET checkpoint_summary = #{summary},
          checkpoint_created_at = CURRENT_TIMESTAMP
      WHERE owner_id = #{ownerId}
        AND document_id = #{documentId}
        AND revision = #{revision}
        AND checkpoint_created_at IS NULL
      """)
  void insertCheckpoint(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("revision") long revision,
      @Param("summary") String summary);

  @Select(
      """
      SELECT revision, title, saved_at, (content->>'schemaVersion')::integer AS content_schema_version,
        checkpoint_created_at AS checkpointed_at, checkpoint_summary AS summary
      FROM knowledge_document_versions
      WHERE owner_id = #{ownerId} AND document_id = #{documentId} AND revision = #{revision}
      """)
  HistoryEntry entryOwned(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("revision") long revision);

  @Select(
      """
      SELECT document_id, revision, title, content::text AS content_json, saved_at
      FROM knowledge_document_versions
      WHERE owner_id = #{ownerId} AND document_id = #{documentId} AND revision = #{revision}
      """)
  HistoryRow findOwned(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("revision") long revision);
}
