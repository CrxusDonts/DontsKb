package com.donts.backend.knowledge.infrastructure.persistence.document;

import java.util.Collection;
import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
public interface DocumentMapper {
  @Select(
      """
      SELECT id, owner_id, title, content::text AS content_json, revision, created_at, updated_at
      FROM knowledge_documents WHERE owner_id = #{ownerId} AND id = #{id} AND trashed_at IS NULL
      """)
  DocumentRow findOwned(@Param("ownerId") String ownerId, @Param("id") String id);

  @Select(
      """
      SELECT EXISTS (
        SELECT 1 FROM knowledge_documents
        WHERE owner_id = #{ownerId} AND id = #{id} AND trashed_at IS NULL
      )
      """)
  boolean existsActiveOwned(@Param("ownerId") String ownerId, @Param("id") String id);

  @Select(
      """
      <script>
      SELECT EXISTS (
        SELECT 1 FROM knowledge_documents
        WHERE owner_id = #{ownerId} AND id IN
        <foreach collection="ids" item="id" open="(" separator="," close=")">
          #{id}
        </foreach>
      )
      </script>
      """)
  boolean anyOwned(@Param("ownerId") String ownerId, @Param("ids") Collection<String> ids);

  @Select(
      "SELECT count(*) FROM knowledge_documents WHERE owner_id = #{ownerId} AND trashed_at IS NULL")
  long countActiveOwned(@Param("ownerId") String ownerId);

  @Select(
      """
      SELECT id, title, revision, updated_at FROM knowledge_documents
      WHERE owner_id = #{ownerId} AND trashed_at IS NULL ORDER BY updated_at DESC, id LIMIT #{limit}
      """)
  List<DocumentRow> listOwned(@Param("ownerId") String ownerId, @Param("limit") int limit);

  @Insert(
      """
      INSERT INTO knowledge_documents
        (id, owner_id, title, content, search_text, revision, created_at, updated_at)
      VALUES (#{id}, #{ownerId}, #{title}, CAST(#{contentJson} AS jsonb), #{searchText},
        #{revision}, #{createdAt}, #{updatedAt})
      """)
  int insert(DocumentRow row);

  @Update(
      """
      UPDATE knowledge_documents SET title = #{row.title}, content = CAST(#{row.contentJson} AS jsonb),
        search_text = #{row.searchText}, revision = #{row.revision}, updated_at = #{row.updatedAt}
      WHERE id = #{row.id} AND owner_id = #{row.ownerId} AND revision = #{expectedRevision} AND trashed_at IS NULL
      """)
  int update(@Param("row") DocumentRow row, @Param("expectedRevision") long expectedRevision);

  @Insert(
      """
      INSERT INTO knowledge_document_versions
        (document_id, owner_id, revision, title, content, saved_at)
      SELECT id, owner_id, revision, title, content, updated_at
      FROM knowledge_documents
      WHERE owner_id = #{ownerId} AND id = #{id} AND revision = #{revision}
      """)
  int appendVersion(
      @Param("ownerId") String ownerId, @Param("id") String id, @Param("revision") long revision);
}
