package com.donts.backend.capture.infrastructure.search;

import com.donts.backend.common.dto.SearchAfter;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface CaptureSearchMapper {
  @Select(
      """
      <script>
      WITH ranked AS (
        SELECT c.id, c.kind, c.user_title, c.raw_text, c.note, c.source_url, c.updated_at,
          CASE WHEN strpos(lower(COALESCE(c.user_title, '')), lower(#{q})) > 0 THEN 3
               WHEN strpos(lower(COALESCE(c.note, '')), lower(#{q})) > 0
                 OR EXISTS (
                   SELECT 1 FROM capture_tag_links tl
                   JOIN capture_tags t ON t.id = tl.tag_id AND t.owner_id = tl.owner_id
                   WHERE tl.owner_id = c.owner_id AND tl.capture_id = c.id
                     AND lower(t.name) LIKE #{pattern} ESCAPE '\\'
                 ) THEN 2
               ELSE 1 END AS score
        FROM captures c
        WHERE c.owner_id = #{ownerId} AND c.trashed_at IS NULL
          AND (lower(COALESCE(c.user_title, '')) LIKE #{pattern} ESCAPE '\\'
            OR lower(COALESCE(c.note, '')) LIKE #{pattern} ESCAPE '\\'
            OR lower(c.raw_text) LIKE #{pattern} ESCAPE '\\'
            OR lower(COALESCE(c.source_hostname, '')) LIKE #{pattern} ESCAPE '\\'
            OR EXISTS (
              SELECT 1 FROM capture_tag_links tl
              JOIN capture_tags t ON t.id = tl.tag_id AND t.owner_id = tl.owner_id
              WHERE tl.owner_id = c.owner_id AND tl.capture_id = c.id
                AND lower(t.name) LIKE #{pattern} ESCAPE '\\'
            ))
          <if test="updatedAfter != null">AND c.updated_at >= #{updatedAfter}</if>
      )
      SELECT * FROM ranked s
      <if test="after != null">
        WHERE s.score &lt; #{after.score}
          OR (s.score = #{after.score} AND s.updated_at &lt; #{after.updatedAt})
          OR (s.score = #{after.score} AND s.updated_at = #{after.updatedAt} AND s.id > #{after.id})
          OR (s.score = #{after.score} AND s.updated_at = #{after.updatedAt} AND s.id = #{after.id}
              AND 'capture' > #{after.type})
      </if>
      ORDER BY s.score DESC, s.updated_at DESC, s.id ASC
      LIMIT #{limit}
      </script>
      """)
  List<CaptureSearchRow> search(
      @Param("ownerId") String ownerId,
      @Param("q") String q,
      @Param("pattern") String pattern,
      @Param("updatedAfter") Instant updatedAfter,
      @Param("after") SearchAfter after,
      @Param("limit") int limit);
}
