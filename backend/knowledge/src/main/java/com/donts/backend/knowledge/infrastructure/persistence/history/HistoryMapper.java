package com.donts.backend.knowledge.infrastructure.persistence.history;

import com.donts.backend.knowledge.domain.history.model.DocumentVersionSummary;
import com.donts.backend.knowledge.domain.history.model.HistoryEntry;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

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
      SELECT v.revision, v.title, v.saved_at, (v.content->>'schemaVersion')::integer AS content_schema_version,
        c.created_at AS checkpointed_at, c.summary
      FROM knowledge_document_versions v
      LEFT JOIN knowledge_document_checkpoints c
        ON c.document_id = v.document_id AND c.revision = v.revision AND c.owner_id = v.owner_id
      WHERE v.owner_id = #{ownerId} AND v.document_id = #{documentId}
      <if test="before != null">AND v.revision &lt;= #{before}</if>
      ORDER BY v.revision DESC LIMIT #{limit}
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

  @Insert(
      """
      INSERT INTO knowledge_document_checkpoints(owner_id, document_id, revision, summary)
      VALUES (#{ownerId}, #{documentId}, #{revision}, #{summary})
      ON CONFLICT (document_id, revision) DO NOTHING
      """)
  void insertCheckpoint(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("revision") long revision,
      @Param("summary") String summary);

  @Select(
      """
      SELECT v.revision, v.title, v.saved_at, (v.content->>'schemaVersion')::integer AS content_schema_version,
        c.created_at AS checkpointed_at, c.summary
      FROM knowledge_document_versions v
      LEFT JOIN knowledge_document_checkpoints c
        ON c.document_id = v.document_id AND c.revision = v.revision AND c.owner_id = v.owner_id
      WHERE v.owner_id = #{ownerId} AND v.document_id = #{documentId} AND v.revision = #{revision}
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
