package com.donts.backend.knowledge.infrastructure.persistence.navigationstate;

import com.donts.backend.knowledge.domain.navigationstate.model.NavigationStateEntry;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Arg;
import org.apache.ibatis.annotations.ConstructorArgs;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface NavigationStateMapper {
  @Select(
      """
      SELECT d.id, d.title, d.revision, d.updated_at, n.parent_id, n.position,
             n.favorited_at, n.visited_at
      FROM knowledge_documents d
      LEFT JOIN knowledge_document_navigation n ON n.document_id = d.id AND n.owner_id = d.owner_id
      WHERE d.owner_id = #{ownerId} AND d.trashed_at IS NULL
      ORDER BY d.created_at, d.id
      LIMIT #{limit}
      """)
  @ConstructorArgs({
    @Arg(column = "id", javaType = String.class),
    @Arg(column = "title", javaType = String.class),
    @Arg(column = "revision", javaType = long.class),
    @Arg(column = "updated_at", javaType = Instant.class),
    @Arg(column = "parent_id", javaType = String.class),
    @Arg(column = "position", javaType = Integer.class),
    @Arg(column = "favorited_at", javaType = Instant.class),
    @Arg(column = "visited_at", javaType = Instant.class)
  })
  List<NavigationStateEntry> listActive(
      @Param("ownerId") String ownerId, @Param("limit") int limit);

  @Insert(
      """
      INSERT INTO knowledge_document_navigation (document_id, owner_id, favorited_at)
      SELECT d.id, d.owner_id, #{favoritedAt,jdbcType=TIMESTAMP_WITH_TIMEZONE}
      FROM knowledge_documents d
      WHERE d.owner_id = #{ownerId} AND d.id = #{documentId} AND d.trashed_at IS NULL
      ON CONFLICT (document_id, owner_id)
      DO UPDATE SET favorited_at = EXCLUDED.favorited_at
      """)
  int favorite(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("favoritedAt") Instant favoritedAt);

  @Insert(
      """
      INSERT INTO knowledge_document_navigation (document_id, owner_id, visited_at)
      SELECT d.id, d.owner_id, #{visitedAt}
      FROM knowledge_documents d
      WHERE d.owner_id = #{ownerId} AND d.id = #{documentId} AND d.trashed_at IS NULL
      ON CONFLICT (document_id, owner_id)
      DO UPDATE SET visited_at = EXCLUDED.visited_at
      """)
  int visit(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("visitedAt") Instant visitedAt);
}
