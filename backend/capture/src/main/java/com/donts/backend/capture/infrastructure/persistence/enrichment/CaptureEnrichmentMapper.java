package com.donts.backend.capture.infrastructure.persistence.enrichment;

import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 收集卡片异步 AI 理解任务与结果的 MyBatis 映射契约。
 */
@Mapper
public interface CaptureEnrichmentMapper {
  @Insert(
      """
      INSERT INTO public.capture_enrichments (
          capture_id, owner_id, status, attempts, updated_at
      ) VALUES (
          #{captureId}, #{ownerId}, 'pending', 0, #{now}
      )
      ON CONFLICT (capture_id) DO NOTHING
      """)
  void scheduleInitial(
      @Param("ownerId") String ownerId,
      @Param("captureId") String captureId,
      @Param("now") Instant now);

  @Insert(
      """
      INSERT INTO public.capture_enrichments (
          capture_id, owner_id, status, attempts, updated_at
      ) VALUES (
          #{captureId}, #{ownerId}, 'pending', 0, #{now}
      )
      ON CONFLICT (capture_id) DO UPDATE
      SET status = 'pending',
          error_code = NULL,
          attempts = 0,
          lease_owner = NULL,
          lease_expires_at = NULL,
          next_attempt_at = NULL,
          updated_at = #{now}
      WHERE public.capture_enrichments.owner_id = #{ownerId}
        AND (
          public.capture_enrichments.lease_expires_at IS NULL
          OR public.capture_enrichments.lease_expires_at < #{now}
        )
      """)
  int scheduleReEnrich(
      @Param("ownerId") String ownerId,
      @Param("captureId") String captureId,
      @Param("now") Instant now);

  @Select(
      """
      <script>
      SELECT capture_id, owner_id, status, summary, image_caption, model_name, basis,
             error_code, attempts, enriched_at, updated_at
      FROM public.capture_enrichments
      WHERE owner_id = #{ownerId}
        AND capture_id IN
        <foreach item="id" collection="captureIds" open="(" separator="," close=")">
          #{id}
        </foreach>
      </script>
      """)
  List<CaptureEnrichmentRow> listOwned(
      @Param("ownerId") String ownerId, @Param("captureIds") List<String> captureIds);

  @Select(
      """
      SELECT capture_id, owner_id, status, summary, image_caption, model_name, basis,
             error_code, attempts, enriched_at, updated_at
      FROM public.capture_enrichments
      WHERE owner_id = #{ownerId} AND capture_id = #{captureId}
      """)
  CaptureEnrichmentRow findOwned(
      @Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Select(
      """
      WITH next_job AS (
        SELECT e.capture_id
        FROM public.capture_enrichments e
        JOIN public.captures c
          ON c.id = e.capture_id AND c.owner_id = e.owner_id
        WHERE e.status = 'pending'
          AND c.trashed_at IS NULL
          AND (e.lease_expires_at IS NULL OR e.lease_expires_at < #{now})
          AND (e.next_attempt_at IS NULL OR e.next_attempt_at <= #{now})
          AND NOT EXISTS (
            SELECT 1
            FROM public.capture_snapshots s
            WHERE s.owner_id = e.owner_id
              AND s.capture_id = e.capture_id
              AND s.status = 'pending'
          )
        ORDER BY e.next_attempt_at NULLS FIRST, e.updated_at ASC, e.capture_id ASC
        FOR UPDATE OF e SKIP LOCKED
        LIMIT 1
      )
      UPDATE public.capture_enrichments e
      SET attempts = e.attempts + 1,
          lease_owner = #{leaseOwner},
          lease_expires_at = #{leaseExpiresAt},
          updated_at = #{now}
      FROM next_job
      WHERE e.capture_id = next_job.capture_id
      RETURNING
        e.capture_id, e.owner_id, e.status, e.summary, e.image_caption, e.model_name, e.basis,
        e.error_code, e.attempts, e.enriched_at, e.updated_at
      """)
  CaptureEnrichmentRow claim(
      @Param("leaseOwner") String leaseOwner,
      @Param("now") Instant now,
      @Param("leaseExpiresAt") Instant leaseExpiresAt);

  @Update(
      """
      UPDATE public.capture_enrichments
      SET status = #{row.status},
          summary = #{row.summary},
          image_caption = #{row.imageCaption},
          model_name = #{row.modelName},
          basis = #{row.basis},
          error_code = #{row.errorCode},
          enriched_at = #{row.enrichedAt},
          updated_at = #{row.updatedAt},
          lease_owner = NULL,
          lease_expires_at = NULL,
          next_attempt_at = NULL
      WHERE capture_id = #{row.captureId}
        AND owner_id = #{row.ownerId}
        AND lease_owner = #{leaseOwner}
      """)
  int complete(@Param("row") CaptureEnrichmentRow row, @Param("leaseOwner") String leaseOwner);

  @Update(
      """
      UPDATE public.capture_enrichments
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
      UPDATE public.capture_enrichments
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
