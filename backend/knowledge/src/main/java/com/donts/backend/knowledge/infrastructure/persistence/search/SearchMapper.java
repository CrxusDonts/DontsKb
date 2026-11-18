package com.donts.backend.knowledge.infrastructure.persistence.search;

import com.donts.backend.common.dto.SearchAfter;
import com.donts.backend.knowledge.api.KnowledgeSearchApi.SearchHit;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface SearchMapper {
  /**
   * 将归一化后的字面查询词转换为可命中 {@code pg_trgm} GIN 索引的小写 {@code LIKE} 包含模式。
   *
   * <p>先按 {@link Locale#ROOT} 转小写，再依次转义 {@code \}、{@code %}、{@code _} 并包裹通配符，
   * 与 SQL 中的 {@code ESCAPE '\'} 语义严格一致。
   *
   * @param query 已去除首尾空白的非空查询词
   * @return 转义后的小写包含模式，例如 {@code %a\\b\%c\_d%}
   */
  static String containsPattern(String query) {
    String escaped =
        query
            .toLowerCase(Locale.ROOT)
            .replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_");
    return "%" + escaped + "%";
  }

  @Select(
      """
      SELECT EXISTS (SELECT 1 FROM knowledge_documents WHERE owner_id = #{ownerId}
        AND id = #{root} AND trashed_at IS NULL)
      """)
  boolean activeOwnedRoot(@Param("ownerId") String ownerId, @Param("root") String root);

  @Select(
      """
      <script>
      WITH RECURSIVE subtree(id) AS (
        SELECT id FROM knowledge_documents
        WHERE owner_id = #{ownerId} AND id = #{root} AND trashed_at IS NULL
        UNION
        SELECT d.id FROM knowledge_documents d
        JOIN knowledge_document_navigation n ON n.document_id = d.id AND n.owner_id = d.owner_id
        JOIN subtree p ON n.parent_id = p.id
        WHERE d.owner_id = #{ownerId} AND d.trashed_at IS NULL
      ), matches AS (
        SELECT d.id AS document_id, d.title, d.updated_at,
          CASE WHEN strpos(lower(d.title), lower(#{q})) &gt; 0 THEN 'title'
            WHEN qt.matched THEN 'tag' ELSE 'body' END AS matched_by,
          CASE WHEN strpos(lower(d.title), lower(#{q})) &gt; 0 THEN 3
            WHEN qt.matched THEN 2 ELSE 1 END AS score,
          CASE WHEN strpos(lower(d.title), lower(#{q})) &gt; 0 OR qt.matched THEN NULL ELSE b.block_id END AS source_block_id,
          substring(COALESCE(b.text, d.search_text)
            FROM greatest(strpos(lower(COALESCE(b.text, d.search_text)), lower(#{q})) - 60, 1) FOR 180) AS snippet
        FROM knowledge_documents d
        CROSS JOIN LATERAL (
          SELECT EXISTS (SELECT 1 FROM knowledge_document_tags dt
            JOIN knowledge_tags t ON t.id = dt.tag_id AND t.owner_id = dt.owner_id
            WHERE dt.owner_id = d.owner_id AND dt.document_id = d.id
              AND lower(t.name) LIKE #{pattern} ESCAPE '\\') AS matched
        ) qt
        LEFT JOIN LATERAL (
          SELECT block_id, text FROM knowledge_document_blocks
          WHERE owner_id = d.owner_id AND document_id = d.id AND lower(text) LIKE #{pattern} ESCAPE '\\'
          ORDER BY position LIMIT 1
        ) b ON true
        WHERE d.owner_id = #{ownerId} AND d.trashed_at IS NULL
          AND (lower(d.title) LIKE #{pattern} ESCAPE '\\' OR qt.matched OR lower(d.search_text) LIKE #{pattern} ESCAPE '\\')
        <if test="root != null">AND d.id IN (SELECT id FROM subtree)</if>
        <if test="updatedAfter != null">AND d.updated_at &gt; #{updatedAfter}</if>
        <if test="tag != null">
          AND EXISTS (SELECT 1 FROM knowledge_document_tags dt
            JOIN knowledge_tags t ON t.id = dt.tag_id AND t.owner_id = dt.owner_id
            WHERE dt.document_id = d.id AND dt.owner_id = d.owner_id AND lower(t.name) = lower(#{tag}))
        </if>
      )
      SELECT document_id, title, snippet, source_block_id, matched_by, score, updated_at FROM matches
      <if test="after != null">
        WHERE score &lt; #{after.score} OR (score = #{after.score} AND
          (updated_at &lt; #{after.updatedAt} OR (updated_at = #{after.updatedAt} AND
            (document_id &gt; #{after.id} OR (document_id = #{after.id} AND 'document' &gt; #{after.type})))))
      </if>
      ORDER BY score DESC, updated_at DESC, document_id ASC LIMIT #{limit}
      </script>
      """)
  List<SearchHit> detailed(
      @Param("ownerId") String ownerId,
      @Param("q") String q,
      @Param("pattern") String pattern,
      @Param("tag") String tag,
      @Param("root") String root,
      @Param("updatedAfter") Instant updatedAfter,
      @Param("after") SearchAfter after,
      @Param("limit") int limit);

  @Select(
      """
      SELECT id, title, revision, updated_at FROM knowledge_documents
      WHERE owner_id = #{ownerId} AND trashed_at IS NULL
        AND (lower(title) LIKE #{pattern} ESCAPE '\\'
          OR lower(search_text) LIKE #{pattern} ESCAPE '\\')
      ORDER BY updated_at DESC, id ASC LIMIT #{limit}
      """)
  List<SearchRow> searchOwned(
      @Param("ownerId") String ownerId,
      @Param("query") String query,
      @Param("pattern") String pattern,
      @Param("limit") int limit);
}
