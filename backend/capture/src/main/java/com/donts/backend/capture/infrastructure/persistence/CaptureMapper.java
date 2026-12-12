package com.donts.backend.capture.infrastructure.persistence;

import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 收集卡片主表、附件、标签、追记与创建回执的 MyBatis 映射契约。
 */
@Mapper
public interface CaptureMapper {
  @Select(
      """
      <script>
      SELECT c.id,c.kind,c.title,c.raw_text,c.source_url,s.title AS snapshot_title
      FROM captures c LEFT JOIN capture_snapshots s ON s.owner_id=c.owner_id AND s.capture_id=c.id
      WHERE c.owner_id=#{owner} AND c.trashed_at IS NULL AND c.id IN
      <foreach item="id" collection="ids" open="(" separator="," close=")">#{id}</foreach>
      </script>
      """)
  List<CaptureTitleRow> displayTitles(String owner, List<String> ids);

  @Select(
      """
      SELECT client_operation_id, request_hash, capture_id, created_at
      FROM public.capture_creation_receipts
      WHERE owner_id = #{ownerId} AND client_operation_id = #{clientOperationId}
      """)
  CaptureReceiptRow findReceipt(
      @Param("ownerId") String ownerId, @Param("clientOperationId") String clientOperationId);

  @Insert(
      """
      INSERT INTO public.capture_creation_receipts (
          owner_id, client_operation_id, request_hash, capture_id, created_at
      ) VALUES (
          #{ownerId}, #{clientOperationId}, #{requestHash}, #{captureId}, #{now}
      )
      """)
  void insertReceipt(
      @Param("ownerId") String ownerId,
      @Param("clientOperationId") String clientOperationId,
      @Param("requestHash") String requestHash,
      @Param("captureId") String captureId,
      @Param("now") Instant now);

  @Insert(
      """
      INSERT INTO public.captures (
          id, owner_id, kind, raw_text, source_url, source_hostname, title,
          pinned, archived, revision, trashed_at, created_at, updated_at
      ) VALUES (
          #{id}, #{ownerId}, #{kind}, #{rawText}, #{sourceUrl}, #{sourceHostname}, #{title},
          #{pinned}, #{archived}, #{revision}, #{trashedAt}, #{createdAt}, #{updatedAt}
      )
      """)
  void insertCapture(CaptureRow row);

  @Insert(
      """
      INSERT INTO public.capture_assets (
          owner_id, capture_id, asset_id, "position", width, height
      ) VALUES (
          #{ownerId}, #{captureId}, #{assetId}, #{position}, #{width}, #{height}
      )
      """)
  void insertAsset(
      @Param("ownerId") String ownerId,
      @Param("captureId") String captureId,
      @Param("assetId") String assetId,
      @Param("position") int position,
      @Param("width") Integer width,
      @Param("height") Integer height);

  @Insert(
      """
      INSERT INTO public.capture_tags (id, owner_id, name, created_at)
      VALUES (#{id}, #{ownerId}, #{name}, #{createdAt})
      ON CONFLICT DO NOTHING
      """)
  void insertTagIfAbsent(
      @Param("id") String id,
      @Param("ownerId") String ownerId,
      @Param("name") String name,
      @Param("createdAt") Instant createdAt);

  @Select(
      """
      SELECT id
      FROM public.capture_tags
      WHERE owner_id = #{ownerId} AND lower(name) = lower(#{name})
      """)
  String findTagId(@Param("ownerId") String ownerId, @Param("name") String name);

  @Insert(
      """
      INSERT INTO public.capture_tag_links (owner_id, capture_id, tag_id, origin, created_at)
      VALUES (#{ownerId}, #{captureId}, #{tagId}, 'user', #{now})
      ON CONFLICT (owner_id, capture_id, tag_id)
      DO UPDATE SET origin = 'user'
      """)
  void upsertUserTagLink(
      @Param("ownerId") String ownerId,
      @Param("captureId") String captureId,
      @Param("tagId") String tagId,
      @Param("now") Instant now);

  @Insert(
      """
      INSERT INTO public.capture_tag_links (owner_id, capture_id, tag_id, origin, created_at)
      VALUES (#{ownerId}, #{captureId}, #{tagId}, 'ai', #{now})
      ON CONFLICT (owner_id, capture_id, tag_id)
      DO NOTHING
      """)
  void insertAiTagLinkIfAbsent(
      @Param("ownerId") String ownerId,
      @Param("captureId") String captureId,
      @Param("tagId") String tagId,
      @Param("now") Instant now);

  @Delete(
      """
      DELETE FROM public.capture_tag_links tl
      USING public.capture_tags t
      WHERE tl.owner_id = #{ownerId}
        AND tl.capture_id = #{captureId}
        AND t.id = tl.tag_id
        AND t.owner_id = tl.owner_id
        AND lower(t.name) = lower(#{tagName})
      """)
  int deleteTagLink(
      @Param("ownerId") String ownerId,
      @Param("captureId") String captureId,
      @Param("tagName") String tagName);

  @Delete(
      """
      DELETE FROM public.capture_tag_links
      WHERE owner_id = #{ownerId} AND capture_id = #{captureId} AND origin = 'ai'
      """)
  void deleteAiTagLinks(@Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Select(
      """
      SELECT id, owner_id, kind, raw_text, source_url, source_hostname, title,
             pinned, archived, revision, trashed_at, created_at, updated_at
      FROM public.captures
      WHERE id = #{captureId} AND owner_id = #{ownerId}
      """)
  CaptureRow findCapture(@Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Select(
      """
      <script>
      SELECT capture_id, asset_id, "position", width, height
      FROM public.capture_assets
      WHERE owner_id = #{ownerId}
        AND capture_id IN
        <foreach item="id" collection="captureIds" open="(" separator="," close=")">
          #{id}
        </foreach>
      ORDER BY capture_id ASC, "position" ASC
      </script>
      """)
  List<CaptureAssetRow> listAssetsByCaptureIds(
      @Param("ownerId") String ownerId, @Param("captureIds") List<String> captureIds);

  @Select(
      """
      <script>
      SELECT tl.capture_id, t.name, tl.origin
      FROM public.capture_tag_links tl
      JOIN public.capture_tags t
        ON t.id = tl.tag_id AND t.owner_id = tl.owner_id
      WHERE tl.owner_id = #{ownerId}
        AND tl.capture_id IN
        <foreach item="id" collection="captureIds" open="(" separator="," close=")">
          #{id}
        </foreach>
      ORDER BY tl.capture_id ASC,
               CASE WHEN tl.origin = 'user' THEN 0 ELSE 1 END ASC,
               lower(t.name) ASC
      </script>
      """)
  List<CaptureTagRow> listTagsByCaptureIds(
      @Param("ownerId") String ownerId, @Param("captureIds") List<String> captureIds);

  @Select(
      """
      SELECT id, owner_id, capture_id, body, created_at, updated_at
      FROM public.capture_entries
      WHERE owner_id = #{ownerId} AND capture_id = #{captureId}
      ORDER BY created_at ASC, id ASC
      """)
  List<CaptureEntryRow> listEntries(
      @Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Select(
      """
      <script>
      SELECT latest.id, latest.owner_id, totals.capture_id, latest.body, latest.created_at,
             latest.updated_at, totals.entry_count
      FROM (
        SELECT capture_id, count(*) AS entry_count
        FROM public.capture_entries
        WHERE owner_id = #{ownerId}
          AND capture_id IN
          <foreach item="id" collection="captureIds" open="(" separator="," close=")">
            #{id}
          </foreach>
        GROUP BY capture_id
      ) totals
      CROSS JOIN LATERAL (
        SELECT id, owner_id, body, created_at, updated_at
        FROM public.capture_entries
        WHERE owner_id = #{ownerId} AND capture_id = totals.capture_id
        ORDER BY created_at DESC, id DESC
        LIMIT 1
      ) latest
      </script>
      """)
  List<CaptureEntrySummaryRow> listEntrySummaries(
      @Param("ownerId") String ownerId, @Param("captureIds") List<String> captureIds);

  @Update(
      """
      UPDATE public.captures
      SET title = #{row.title},
          pinned = #{row.pinned},
          archived = #{row.archived},
          revision = #{row.revision},
          trashed_at = #{row.trashedAt},
          updated_at = #{row.updatedAt}
      WHERE id = #{row.id}
        AND owner_id = #{row.ownerId}
        AND revision = #{baseRevision}
      """)
  int updateCapture(@Param("row") CaptureRow row, @Param("baseRevision") long baseRevision);

  @Update(
      """
      UPDATE public.captures
      SET revision = revision + 1, updated_at = #{updatedAt}
      WHERE id = #{captureId} AND owner_id = #{ownerId} AND trashed_at IS NULL
      """)
  int bumpRevision(
      @Param("ownerId") String ownerId,
      @Param("captureId") String captureId,
      @Param("updatedAt") Instant updatedAt);

  @Select(
      """
      SELECT id
      FROM public.captures
      WHERE id = #{captureId} AND owner_id = #{ownerId} AND trashed_at IS NOT NULL
      FOR UPDATE
      """)
  String lockTrashedCaptureId(
      @Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Delete(
      """
      DELETE FROM public.capture_assets
      WHERE owner_id = #{ownerId} AND capture_id = #{captureId}
      """)
  int deleteAssetsByCapture(@Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Delete(
      """
      DELETE FROM public.capture_creation_receipts
      WHERE owner_id = #{ownerId} AND capture_id = #{captureId}
      """)
  int deleteCreationReceiptsByCapture(
      @Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Delete(
      """
      DELETE FROM public.capture_enrichments
      WHERE owner_id = #{ownerId} AND capture_id = #{captureId}
      """)
  int deleteEnrichmentsByCapture(
      @Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Delete(
      """
      DELETE FROM public.capture_entries
      WHERE owner_id = #{ownerId} AND capture_id = #{captureId}
      """)
  int deleteEntriesByCapture(
      @Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Delete(
      """
      DELETE FROM public.capture_snapshots
      WHERE owner_id = #{ownerId} AND capture_id = #{captureId}
      """)
  int deleteSnapshotsByCapture(
      @Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Delete(
      """
      DELETE FROM public.capture_tag_links
      WHERE owner_id = #{ownerId} AND capture_id = #{captureId}
      """)
  int deleteTagLinksByCapture(
      @Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Delete(
      """
      DELETE FROM public.captures
      WHERE id = #{captureId} AND owner_id = #{ownerId} AND trashed_at IS NOT NULL
      """)
  int deleteTrashed(@Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Select(
      """
      <script>
      SELECT c.id, c.owner_id, c.kind, c.raw_text, c.source_url, c.source_hostname, c.title,
             c.pinned, c.archived, c.revision, c.trashed_at, c.created_at, c.updated_at
      FROM public.captures c
      WHERE c.owner_id = #{ownerId}
      <choose>
        <when test="view == 'pinned'">
          AND c.trashed_at IS NULL AND c.archived = FALSE AND c.pinned = TRUE
        </when>
        <when test="view == 'archived'">
          AND c.trashed_at IS NULL AND c.archived = TRUE
        </when>
        <when test="view == 'trashed'">
          AND c.trashed_at IS NOT NULL
        </when>
        <otherwise>
          AND c.trashed_at IS NULL AND c.archived = FALSE
        </otherwise>
      </choose>
      <if test="kind != null">
        AND c.kind = #{kind}
      </if>
      <if test="tag != null">
        AND EXISTS (
          SELECT 1
          FROM public.capture_tag_links tl
          JOIN public.capture_tags t
            ON t.id = tl.tag_id AND t.owner_id = tl.owner_id
          WHERE tl.owner_id = c.owner_id
            AND tl.capture_id = c.id
            AND lower(t.name) = lower(#{tag})
        )
      </if>
      <if test="searchPattern != null">
        AND (
          lower(c.raw_text) LIKE #{searchPattern} ESCAPE '\\'
          OR lower(COALESCE(c.title, '')) LIKE #{searchPattern} ESCAPE '\\'
          OR lower(COALESCE(c.source_hostname, '')) LIKE #{searchPattern} ESCAPE '\\'
          OR EXISTS (
            SELECT 1
            FROM public.capture_tag_links tl
            JOIN public.capture_tags t
              ON t.id = tl.tag_id AND t.owner_id = tl.owner_id
            WHERE tl.owner_id = c.owner_id
              AND tl.capture_id = c.id
              AND lower(t.name) LIKE #{searchPattern} ESCAPE '\\'
          )
          OR EXISTS (
            SELECT 1
            FROM public.capture_entries e
            WHERE e.owner_id = c.owner_id
              AND e.capture_id = c.id
              AND lower(e.body) LIKE #{searchPattern} ESCAPE '\\'
          )
          OR EXISTS (
            SELECT 1
            FROM public.capture_snapshots cs
            WHERE cs.owner_id = c.owner_id
              AND cs.capture_id = c.id
              AND (
                (cs.title IS NOT NULL AND lower(COALESCE(cs.title, '')) LIKE #{searchPattern} ESCAPE '\\')
                OR (cs.description IS NOT NULL AND lower(COALESCE(cs.description, '')) LIKE #{searchPattern} ESCAPE '\\')
                OR (cs.readable_markdown IS NOT NULL AND lower(COALESCE(cs.readable_markdown, '')) LIKE #{searchPattern} ESCAPE '\\')
              )
          )
          OR EXISTS (
            SELECT 1
            FROM public.capture_enrichments ce
            WHERE ce.owner_id = c.owner_id
              AND ce.capture_id = c.id
              AND ce.status = 'ready'
              AND (
                (ce.summary IS NOT NULL AND lower(COALESCE(ce.summary, '')) LIKE #{searchPattern} ESCAPE '\\')
                OR (ce.image_caption IS NOT NULL AND lower(COALESCE(ce.image_caption, '')) LIKE #{searchPattern} ESCAPE '\\')
              )
          )
        )
      </if>
      <if test="hasCursor">
        <choose>
          <when test="view == 'trashed'">
            AND (
              c.trashed_at &lt; #{cursorTrashedAt}
              OR (c.trashed_at = #{cursorTrashedAt} AND c.id &lt; #{cursorId})
            )
          </when>
          <when test="view == 'recent'">
            AND (c.created_at, c.id) &lt; (#{cursorCreatedAt}, #{cursorId})
          </when>
          <otherwise>
            AND (
              (#{cursorPinned} AND NOT c.pinned)
              OR (
                c.pinned = #{cursorPinned}
                AND (
                  c.created_at &lt; #{cursorCreatedAt}
                  OR (c.created_at = #{cursorCreatedAt} AND c.id &lt; #{cursorId})
                )
              )
            )
          </otherwise>
        </choose>
      </if>
      <choose>
        <when test="view == 'trashed'">
          ORDER BY c.trashed_at DESC, c.id DESC
        </when>
        <when test="view == 'recent'">
          ORDER BY c.created_at DESC, c.id DESC
        </when>
        <when test="view == 'random'">
          ORDER BY random()
        </when>
        <otherwise>
          ORDER BY c.pinned DESC, c.created_at DESC, c.id DESC
        </otherwise>
      </choose>
      LIMIT #{limit}
      </script>
      """)
  List<CaptureRow> listOwned(
      @Param("ownerId") String ownerId,
      @Param("view") String view,
      @Param("kind") String kind,
      @Param("tag") String tag,
      @Param("searchPattern") String searchPattern,
      @Param("hasCursor") boolean hasCursor,
      @Param("cursorPinned") boolean cursorPinned,
      @Param("cursorCreatedAt") Instant cursorCreatedAt,
      @Param("cursorTrashedAt") Instant cursorTrashedAt,
      @Param("cursorId") String cursorId,
      @Param("limit") int limit);

  @Select(
      """
      SELECT
        COUNT(*) FILTER (WHERE trashed_at IS NULL AND NOT archived) AS total,
        COUNT(*) FILTER (WHERE trashed_at IS NULL AND NOT archived AND pinned) AS pinned,
        COUNT(*) FILTER (WHERE trashed_at IS NULL AND archived) AS archived,
        COUNT(*) FILTER (WHERE trashed_at IS NOT NULL) AS trashed
      FROM public.captures
      WHERE owner_id = #{ownerId}
      """)
  CaptureStatsRow stats(@Param("ownerId") String ownerId);

  @Select(
      """
      SELECT t.name AS name, COUNT(DISTINCT c.id) AS count
      FROM public.capture_tags t
      JOIN public.capture_tag_links tl
        ON tl.owner_id = t.owner_id AND tl.tag_id = t.id
      JOIN public.captures c
        ON c.id = tl.capture_id AND c.owner_id = tl.owner_id
      WHERE t.owner_id = #{ownerId}
        AND c.trashed_at IS NULL
      GROUP BY t.id, t.name
      HAVING COUNT(DISTINCT c.id) > 0
      ORDER BY count DESC, lower(t.name) ASC
      LIMIT #{limit}
      """)
  List<CaptureTagCountRow> listTagCounts(
      @Param("ownerId") String ownerId, @Param("limit") int limit);

  @Insert(
      """
      INSERT INTO public.capture_entries (
          id, owner_id, capture_id, body, created_at, updated_at
      ) VALUES (
          #{id}, #{ownerId}, #{captureId}, #{body}, #{createdAt}, #{updatedAt}
      )
      """)
  void insertEntry(CaptureEntryRow row);

  @Update(
      """
      UPDATE public.capture_entries
      SET body = #{body}, updated_at = #{updatedAt}
      WHERE id = #{entryId} AND owner_id = #{ownerId} AND capture_id = #{captureId}
      """)
  int updateEntry(
      @Param("ownerId") String ownerId,
      @Param("captureId") String captureId,
      @Param("entryId") String entryId,
      @Param("body") String body,
      @Param("updatedAt") Instant updatedAt);

  @Delete(
      """
      DELETE FROM public.capture_entries
      WHERE id = #{entryId} AND owner_id = #{ownerId} AND capture_id = #{captureId}
      """)
  int deleteEntry(
      @Param("ownerId") String ownerId,
      @Param("captureId") String captureId,
      @Param("entryId") String entryId);
}
