package com.donts.backend.blog.infrastructure.persistence.share;

import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** {@code document_shares} 表 MyBatis 映射器。 */
@Mapper
public interface DocumentShareMapper {
  String COLUMNS =
      "id, owner_id, document_id, token, enabled, expires_at, revision, created_at, updated_at";

  @Select(
      "SELECT "
          + COLUMNS
          + " FROM document_shares WHERE owner_id = #{ownerId} AND document_id = #{documentId}")
  DocumentShareRow findByOwnerAndDocument(
      @Param("ownerId") String ownerId, @Param("documentId") String documentId);

  @Select("SELECT " + COLUMNS + " FROM document_shares WHERE token = #{token}")
  DocumentShareRow findByToken(@Param("token") String token);

  @Select(
      "SELECT "
          + COLUMNS
          + " FROM document_shares WHERE owner_id = #{ownerId} ORDER BY updated_at DESC, id ASC")
  List<DocumentShareRow> listByOwner(@Param("ownerId") String ownerId);

  @Insert(
      """
      INSERT INTO document_shares
        (id, owner_id, document_id, token, enabled, expires_at, revision, created_at, updated_at)
      VALUES
        (#{id}, #{ownerId}, #{documentId}, #{token}, #{enabled}, #{expiresAt},
         #{revision}, #{createdAt}, #{updatedAt})
      """)
  int insert(DocumentShareRow row);

  @Update(
      """
      UPDATE document_shares
      SET token = #{token},
          enabled = #{enabled},
          expires_at = #{expiresAt},
          revision = #{nextRevision},
          updated_at = #{updatedAt}
      WHERE owner_id = #{ownerId}
        AND document_id = #{documentId}
        AND revision = #{expectedRevision}
      """)
  int update(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("token") String token,
      @Param("enabled") boolean enabled,
      @Param("expiresAt") Instant expiresAt,
      @Param("nextRevision") long nextRevision,
      @Param("expectedRevision") long expectedRevision,
      @Param("updatedAt") Instant updatedAt);

  @Delete("DELETE FROM document_shares WHERE owner_id = #{ownerId} AND document_id = #{documentId}")
  int deleteByOwnerAndDocument(
      @Param("ownerId") String ownerId, @Param("documentId") String documentId);
}
