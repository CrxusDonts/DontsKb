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
               WHEN strpos(lower(COALESCE(c.note, '')), lower(#{q})) > 0 THEN 2
               ELSE 1 END AS score
        FROM captures c
        WHERE c.owner_id = #{ownerId} AND c.trashed_at IS NULL
          AND (strpos(lower(COALESCE(c.user_title, '')), lower(#{q})) > 0
            OR strpos(lower(COALESCE(c.note, '')), lower(#{q})) > 0
            OR strpos(lower(c.raw_text), lower(#{q})) > 0
            OR strpos(lower(COALESCE(c.source_hostname, '')), lower(#{q})) > 0)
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
      @Param("updatedAfter") Instant updatedAfter,
      @Param("after") SearchAfter after,
      @Param("limit") int limit);
}
