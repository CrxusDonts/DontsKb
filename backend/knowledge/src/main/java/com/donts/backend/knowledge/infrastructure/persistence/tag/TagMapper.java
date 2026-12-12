package com.donts.backend.knowledge.infrastructure.persistence.tag;

import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.*;

@Mapper
public interface TagMapper {
  @Select(
      """
      SELECT id, owner_id, name, created_at FROM knowledge_tags
      WHERE owner_id = #{ownerId} ORDER BY lower(name), id LIMIT #{limit}
      """)
  @Arg(column = "id", javaType = String.class)
  @Arg(column = "owner_id", javaType = String.class)
  @Arg(column = "name", javaType = String.class)
  @Arg(column = "created_at", javaType = Instant.class)
  List<Tag> listOwned(@Param("ownerId") String ownerId, @Param("limit") int limit);

  @Select(
      """
      SELECT id, owner_id, name, created_at FROM knowledge_tags
      WHERE owner_id = #{ownerId} AND id = #{tagId}
      """)
  @Arg(column = "id", javaType = String.class)
  @Arg(column = "owner_id", javaType = String.class)
  @Arg(column = "name", javaType = String.class)
  @Arg(column = "created_at", javaType = Instant.class)
  Tag findOwned(@Param("ownerId") String ownerId, @Param("tagId") String tagId);

  @Select(
      """
      SELECT id, owner_id, name, created_at FROM knowledge_tags
      WHERE owner_id = #{ownerId} AND lower(name) = lower(#{name})
      """)
  @Arg(column = "id", javaType = String.class)
  @Arg(column = "owner_id", javaType = String.class)
  @Arg(column = "name", javaType = String.class)
  @Arg(column = "created_at", javaType = Instant.class)
  Tag findOwnedByName(@Param("ownerId") String ownerId, @Param("name") String name);

  @Insert(
      """
      INSERT INTO knowledge_tags (id, owner_id, name, created_at)
      VALUES (#{id}, #{ownerId}, #{name}, #{createdAt})
      """)
  int insert(Tag tag);

  @Insert(
      """
      <script>
      INSERT INTO knowledge_tags (id, owner_id, name, created_at) VALUES
      <foreach collection="tags" item="tag" separator=",">
        (#{tag.id}, #{tag.ownerId}, #{tag.name}, #{tag.createdAt})
      </foreach>
      ON CONFLICT (owner_id, lower(name)) DO NOTHING
      </script>
      """)
  int insertMissing(@Param("tags") List<Tag> tags);

  @Insert(
      """
      <script>
      INSERT INTO knowledge_document_tags (document_id, tag_id, owner_id)
      SELECT d.id, t.id, d.owner_id
      FROM (VALUES
        <foreach collection="namesByDocument" index="documentId" item="names" separator=",">
          <foreach collection="names" item="name" separator=",">
            (#{documentId}, #{name})
          </foreach>
        </foreach>
      ) AS requested(document_id, name)
      JOIN knowledge_documents d ON d.id = requested.document_id
        AND d.owner_id = #{ownerId} AND d.trashed_at IS NULL
      JOIN knowledge_tags t ON t.owner_id = d.owner_id AND lower(t.name) = lower(requested.name)
      ON CONFLICT (document_id, tag_id) DO NOTHING
      </script>
      """)
  int insertImportedLinks(
      @Param("ownerId") String ownerId,
      @Param("namesByDocument") Map<String, List<String>> namesByDocument);

  @Update(
      """
      UPDATE knowledge_tags SET name = #{name} WHERE owner_id = #{ownerId} AND id = #{id}
      """)
  int rename(Tag tag);

  @Delete("DELETE FROM knowledge_document_tags WHERE owner_id = #{ownerId} AND tag_id = #{tagId}")
  int deleteTagLinks(@Param("ownerId") String ownerId, @Param("tagId") String tagId);

  @Delete("DELETE FROM knowledge_tags WHERE owner_id = #{ownerId} AND id = #{tagId}")
  int deleteOwned(@Param("ownerId") String ownerId, @Param("tagId") String tagId);

  @Select(
      """
      SELECT t.id, t.owner_id, t.name, t.created_at
      FROM knowledge_tags t
      JOIN knowledge_document_tags dt ON dt.tag_id = t.id AND dt.owner_id = t.owner_id
      JOIN knowledge_documents d ON d.id = dt.document_id AND d.owner_id = dt.owner_id
      WHERE t.owner_id = #{ownerId} AND d.id = #{documentId} AND d.trashed_at IS NULL
      ORDER BY lower(t.name), t.id
      """)
  @Arg(column = "id", javaType = String.class)
  @Arg(column = "owner_id", javaType = String.class)
  @Arg(column = "name", javaType = String.class)
  @Arg(column = "created_at", javaType = Instant.class)
  List<Tag> listDocumentTags(
      @Param("ownerId") String ownerId, @Param("documentId") String documentId);

  @Select(
      """
      <script>
      SELECT id, owner_id, name, created_at FROM knowledge_tags
      WHERE owner_id = #{ownerId} AND id IN
      <foreach collection="tagIds" item="tagId" open="(" separator="," close=")">
        #{tagId}
      </foreach>
      ORDER BY lower(name), id
      </script>
      """)
  @Arg(column = "id", javaType = String.class)
  @Arg(column = "owner_id", javaType = String.class)
  @Arg(column = "name", javaType = String.class)
  @Arg(column = "created_at", javaType = Instant.class)
  List<Tag> findOwnedByIds(@Param("ownerId") String ownerId, @Param("tagIds") List<String> tagIds);

  @Select(
      """
      SELECT EXISTS (SELECT 1 FROM knowledge_documents
        WHERE owner_id = #{ownerId} AND id = #{documentId} AND trashed_at IS NULL)
      """)
  boolean activeDocumentExists(
      @Param("ownerId") String ownerId, @Param("documentId") String documentId);

  @Delete(
      """
      DELETE FROM knowledge_document_tags dt USING knowledge_documents d
      WHERE dt.document_id = d.id AND dt.owner_id = d.owner_id
        AND dt.owner_id = #{ownerId} AND dt.document_id = #{documentId}
        AND d.trashed_at IS NULL
      """)
  int deleteDocumentTags(@Param("ownerId") String ownerId, @Param("documentId") String documentId);

  @Insert(
      """
      <script>
      INSERT INTO knowledge_document_tags (document_id, tag_id, owner_id)
      SELECT d.id, t.id, d.owner_id FROM knowledge_documents d
      JOIN knowledge_tags t ON t.owner_id = d.owner_id
      WHERE d.owner_id = #{ownerId} AND d.id = #{documentId} AND d.trashed_at IS NULL
        AND t.id IN
      <foreach collection="tagIds" item="tagId" open="(" separator="," close=")">
        #{tagId}
      </foreach>
      </script>
      """)
  int insertDocumentTags(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("tagIds") List<String> tagIds);

  @Select(
      """
      SELECT d.id, d.title, d.revision, d.updated_at FROM knowledge_documents d
      JOIN knowledge_document_tags dt ON dt.document_id = d.id AND dt.owner_id = d.owner_id
      JOIN knowledge_tags t ON t.id = dt.tag_id AND t.owner_id = dt.owner_id
      WHERE t.owner_id = #{ownerId} AND t.id = #{tagId} AND d.trashed_at IS NULL
      ORDER BY d.updated_at DESC, d.id ASC LIMIT #{limit}
      """)
  @Arg(column = "id", javaType = String.class)
  @Arg(column = "title", javaType = String.class)
  @Arg(column = "revision", javaType = long.class)
  @Arg(column = "updated_at", javaType = Instant.class)
  List<DocumentSummary> listDocuments(
      @Param("ownerId") String ownerId, @Param("tagId") String tagId, @Param("limit") int limit);
}
