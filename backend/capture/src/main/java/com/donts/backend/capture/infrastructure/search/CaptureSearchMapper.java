package com.donts.backend.capture.infrastructure.search;

import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 覆盖主卡、标签、追记、网页快照与 AI 理解结果的收集全局检索 Mapper。
 */
@Mapper
public interface CaptureSearchMapper {
  @Select(
      """
      <script>
      WITH candidates AS (
        SELECT
          c.id AS capture_id,
          c.kind AS kind,
          c.title AS title,
          cs.title AS snapshot_title,
          c.raw_text AS raw_text,
          c.source_url AS source_url,
          c.source_hostname AS source_hostname,
          cs.description AS snapshot_description,
          cs.readable_markdown AS snapshot_markdown,
          ce.summary AS enrichment_summary,
          ce.image_caption AS image_caption,
          c.updated_at AS updated_at,
          (
            SELECT t.name
            FROM public.capture_tag_links tl
            JOIN public.capture_tags t
              ON t.id = tl.tag_id AND t.owner_id = tl.owner_id
            WHERE tl.owner_id = c.owner_id
              AND tl.capture_id = c.id
              AND lower(t.name) LIKE #{pattern} ESCAPE '\\'
            ORDER BY CASE WHEN tl.origin = 'user' THEN 0 ELSE 1 END ASC, lower(t.name) ASC
            LIMIT 1
          ) AS matched_tag,
          (
            SELECT e.body
            FROM public.capture_entries e
            WHERE e.owner_id = c.owner_id
              AND e.capture_id = c.id
              AND lower(e.body) LIKE #{pattern} ESCAPE '\\'
            ORDER BY e.created_at DESC, e.id DESC
            LIMIT 1
          ) AS matched_entry,
          (
            lower(COALESCE(c.title, '')) LIKE #{pattern} ESCAPE '\\'
            OR lower(COALESCE(cs.title, '')) LIKE #{pattern} ESCAPE '\\'
          ) AS title_matched,
          (
            lower(COALESCE(ce.summary, '')) LIKE #{pattern} ESCAPE '\\'
            OR lower(COALESCE(ce.image_caption, '')) LIKE #{pattern} ESCAPE '\\'
          ) AS enrichment_matched,
          (
            lower(c.raw_text) LIKE #{pattern} ESCAPE '\\'
            OR lower(COALESCE(c.source_hostname, '')) LIKE #{pattern} ESCAPE '\\'
            OR lower(COALESCE(cs.description, '')) LIKE #{pattern} ESCAPE '\\'
            OR lower(COALESCE(cs.readable_markdown, '')) LIKE #{pattern} ESCAPE '\\'
          ) AS raw_matched
        FROM public.captures c
        LEFT JOIN public.capture_snapshots cs
          ON cs.capture_id = c.id AND cs.owner_id = c.owner_id
        LEFT JOIN public.capture_enrichments ce
          ON ce.capture_id = c.id AND ce.owner_id = c.owner_id
        WHERE c.owner_id = #{ownerId}
          AND c.trashed_at IS NULL
          <if test="updatedAfter != null">
            AND c.updated_at &gt;= #{updatedAfter}
          </if>
      ),
      scored AS (
        SELECT
          capture_id,
          kind,
          title,
          snapshot_title,
          raw_text,
          source_url,
          source_hostname,
          snapshot_description,
          snapshot_markdown,
          enrichment_summary,
          image_caption,
          matched_tag,
          matched_entry,
          updated_at,
          CASE
            WHEN title_matched THEN 3
            WHEN enrichment_matched OR matched_tag IS NOT NULL OR matched_entry IS NOT NULL THEN 2
            ELSE 1
          END AS score,
          CASE
            WHEN title_matched THEN 'title'
            WHEN enrichment_matched OR matched_tag IS NOT NULL OR matched_entry IS NOT NULL THEN 'note'
            ELSE 'raw'
          END AS matched_by
        FROM candidates
        WHERE title_matched
           OR enrichment_matched
           OR matched_tag IS NOT NULL
           OR matched_entry IS NOT NULL
           OR raw_matched
      )
      SELECT
        capture_id, kind, title, snapshot_title, raw_text, source_url, source_hostname,
        snapshot_description, snapshot_markdown, enrichment_summary, image_caption,
        matched_tag, matched_entry, matched_by, score, updated_at
      FROM scored
      <if test="afterScore != null">
        WHERE (
          score &lt; #{afterScore}
          OR (score = #{afterScore} AND updated_at &lt; #{afterUpdatedAt})
          OR (
            score = #{afterScore}
            AND updated_at = #{afterUpdatedAt}
            AND (
              capture_id &gt; #{afterId}
              OR (capture_id = #{afterId} AND 'capture' &gt; #{afterType})
            )
          )
        )
      </if>
      ORDER BY score DESC, updated_at DESC, capture_id ASC
      LIMIT #{limit}
      </script>
      """)
  List<CaptureSearchRow> search(
      @Param("ownerId") String ownerId,
      @Param("pattern") String pattern,
      @Param("updatedAfter") Instant updatedAfter,
      @Param("afterScore") Integer afterScore,
      @Param("afterUpdatedAt") Instant afterUpdatedAt,
      @Param("afterId") String afterId,
      @Param("afterType") String afterType,
      @Param("limit") int limit);
}
