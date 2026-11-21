package com.donts.backend.capture.infrastructure.persistence.snapshot;

import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 网页快照与封面图任务的 MyBatis 映射契约。
 */
@Mapper
public interface CaptureSnapshotMapper {
  @Insert(
      """
      INSERT INTO public.capture_snapshots (
          capture_id, owner_id, status, origin, title, description, site_name, author,
          cover_asset_id, cover_width, cover_height, cover_image_url, readable_markdown,
          error_code, attempts, fetched_at, updated_at
      ) VALUES (
          #{captureId}, #{ownerId}, #{status}, #{origin}, #{title}, #{description},
          #{siteName}, #{author}, #{coverAssetId}, #{coverWidth}, #{coverHeight},
          #{coverImageUrl}, #{readableMarkdown}, #{errorCode}, #{attempts},
          #{fetchedAt}, #{updatedAt}
      )
      ON CONFLICT (capture_id) DO UPDATE
      SET status = EXCLUDED.status,
          origin = EXCLUDED.origin,
          title = EXCLUDED.title,
          description = EXCLUDED.description,
          site_name = EXCLUDED.site_name,
          author = EXCLUDED.author,
          cover_asset_id = EXCLUDED.cover_asset_id,
          cover_width = EXCLUDED.cover_width,
          cover_height = EXCLUDED.cover_height,
          cover_image_url = EXCLUDED.cover_image_url,
          readable_markdown = EXCLUDED.readable_markdown,
          error_code = EXCLUDED.error_code,
          attempts = EXCLUDED.attempts,
          fetched_at = EXCLUDED.fetched_at,
          updated_at = EXCLUDED.updated_at,
          lease_owner = NULL,
          lease_expires_at = NULL,
          next_attempt_at = NULL
      """)
  void upsertInitial(CaptureSnapshotRow row);

  @Insert(
      """
      INSERT INTO public.capture_snapshots (
          capture_id, owner_id, status, origin, attempts, updated_at
      ) VALUES (
          #{captureId}, #{ownerId}, 'pending', 'server', 0, #{now}
      )
      ON CONFLICT (capture_id) DO UPDATE
      SET status = 'pending',
          origin = 'server',
          cover_image_url = NULL,
          error_code = NULL,
          attempts = 0,
          lease_owner = NULL,
          lease_expires_at = NULL,
          next_attempt_at = NULL,
          updated_at = #{now}
      WHERE public.capture_snapshots.owner_id = #{ownerId}
        AND (
          public.capture_snapshots.lease_expires_at IS NULL
          OR public.capture_snapshots.lease_expires_at < #{now}
        )
      """)
  int scheduleRefresh(
      @Param("ownerId") String ownerId,
      @Param("captureId") String captureId,
      @Param("now") Instant now);

  @Select(
      """
      <script>
      SELECT capture_id, owner_id, status, origin, title, description, site_name, author,
             cover_asset_id, cover_width, cover_height, cover_image_url, readable_markdown,
             error_code, attempts, fetched_at, updated_at
      FROM public.capture_snapshots
      WHERE owner_id = #{ownerId}
        AND capture_id IN
        <foreach item="id" collection="captureIds" open="(" separator="," close=")">
          #{id}
        </foreach>
      </script>
      """)
  List<CaptureSnapshotRow> listOwned(
      @Param("ownerId") String ownerId, @Param("captureIds") List<String> captureIds);

  @Select(
      """
      SELECT capture_id, owner_id, status, origin, title, description, site_name, author,
             cover_asset_id, cover_width, cover_height, cover_image_url, readable_markdown,
             error_code, attempts, fetched_at, updated_at
      FROM public.capture_snapshots
      WHERE owner_id = #{ownerId} AND capture_id = #{captureId}
      """)
  CaptureSnapshotRow findOwned(
      @Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Select(
      """
      WITH next_job AS (
        SELECT s.capture_id, c.source_url
        FROM public.capture_snapshots s
        JOIN public.captures c
          ON c.id = s.capture_id AND c.owner_id = s.owner_id
        WHERE s.status = 'pending'
          AND c.trashed_at IS NULL
          AND c.source_url IS NOT NULL
          AND (s.lease_expires_at IS NULL OR s.lease_expires_at < #{now})
          AND (s.next_attempt_at IS NULL OR s.next_attempt_at <= #{now})
        ORDER BY s.next_attempt_at NULLS FIRST, s.updated_at ASC, s.capture_id ASC
        FOR UPDATE OF s SKIP LOCKED
        LIMIT 1
      )
      UPDATE public.capture_snapshots s
      SET attempts = s.attempts + 1,
          lease_owner = #{leaseOwner},
          lease_expires_at = #{leaseExpiresAt},
          updated_at = #{now}
      FROM next_job
      WHERE s.capture_id = next_job.capture_id
      RETURNING
        s.capture_id, s.owner_id, next_job.source_url, s.status, s.origin,
        s.title, s.description, s.site_name, s.author,
        s.cover_asset_id, s.cover_width, s.cover_height, s.cover_image_url,
        s.readable_markdown, s.error_code, s.attempts, s.fetched_at, s.updated_at
      """)
  CaptureSnapshotRow claim(
      @Param("leaseOwner") String leaseOwner,
      @Param("now") Instant now,
      @Param("leaseExpiresAt") Instant leaseExpiresAt);

  @Update(
      """
      UPDATE public.capture_snapshots
      SET status = #{row.status},
          origin = #{row.origin},
          title = #{row.title},
          description = #{row.description},
          site_name = #{row.siteName},
          author = #{row.author},
          cover_asset_id = #{row.coverAssetId},
          cover_width = #{row.coverWidth},
          cover_height = #{row.coverHeight},
          cover_image_url = #{row.coverImageUrl},
          readable_markdown = #{row.readableMarkdown},
          error_code = #{row.errorCode},
          fetched_at = #{row.fetchedAt},
          updated_at = #{row.updatedAt},
          lease_owner = NULL,
          lease_expires_at = NULL,
          next_attempt_at = NULL
      WHERE capture_id = #{row.captureId}
        AND owner_id = #{row.ownerId}
        AND lease_owner = #{leaseOwner}
      """)
  int complete(@Param("row") CaptureSnapshotRow row, @Param("leaseOwner") String leaseOwner);

  @Update(
      """
      UPDATE public.capture_snapshots
      SET status = 'pending',
          error_code = #{errorCode},
          next_attempt_at = #{nextAttemptAt},
          updated_at = #{now},
          lease_owner = NULL,
          lease_expires_at = NULL
      WHERE capture_id = #{captureId}
        AND owner_id = #{ownerId}
        AND lease_owner = #{leaseOwner}
      """)
  int scheduleRetry(
      @Param("captureId") String captureId,
      @Param("ownerId") String ownerId,
      @Param("leaseOwner") String leaseOwner,
      @Param("errorCode") String errorCode,
      @Param("nextAttemptAt") Instant nextAttemptAt,
      @Param("now") Instant now);

  @Update(
      """
      UPDATE public.capture_snapshots
      SET status = 'pending',
          attempts = GREATEST(attempts - 1, 0),
          updated_at = #{now},
          lease_owner = NULL,
          lease_expires_at = NULL
      WHERE capture_id = #{captureId}
        AND owner_id = #{ownerId}
        AND lease_owner = #{leaseOwner}
      """)
  int releaseLease(
      @Param("captureId") String captureId,
      @Param("ownerId") String ownerId,
      @Param("leaseOwner") String leaseOwner,
      @Param("now") Instant now);
}
