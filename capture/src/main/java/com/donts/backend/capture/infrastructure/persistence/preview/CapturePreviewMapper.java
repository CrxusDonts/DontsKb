package com.donts.backend.capture.infrastructure.persistence.preview;

import com.donts.backend.capture.domain.preview.model.PreviewJob;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface CapturePreviewMapper {
  @Insert(
      """
      INSERT INTO capture_url_previews(capture_id,owner_id,status,queued_at)
      SELECT id,owner_id,'pending',#{now} FROM captures
      WHERE owner_id=#{owner} AND id=#{id} AND source_url IS NOT NULL AND trashed_at IS NULL
      ON CONFLICT(capture_id,owner_id) DO NOTHING
      """)
  int schedule(@Param("owner") String owner, @Param("id") String id, @Param("now") Instant now);

  @Update(
      """
      UPDATE capture_url_previews p SET status='pending',metadata=NULL,error_code=NULL,checked_at=NULL,
      lease_id=NULL,lease_until=NULL,queued_at=#{now}
      WHERE p.owner_id=#{owner} AND p.capture_id=#{id} AND (p.lease_until IS NULL OR p.lease_until<=#{now})
      AND EXISTS(SELECT 1 FROM captures c WHERE c.id=p.capture_id AND c.owner_id=p.owner_id AND c.trashed_at IS NULL AND c.source_url IS NOT NULL)
      """)
  int retry(@Param("owner") String owner, @Param("id") String id, @Param("now") Instant now);

  @Select(
      """
      <script>SELECT capture_id,status,metadata::text,error_code,checked_at FROM capture_url_previews
      WHERE owner_id=#{owner} AND capture_id IN
      <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
      </script>
      """)
  List<Row> listOwned(@Param("owner") String owner, @Param("ids") List<String> ids);

  /**
   * 单语句SKIP LOCKED租约认领，事务在任何DNS/HTTP之前结束。
   */
  @Select(
      value =
          """
          WITH next_job AS (
          SELECT p.capture_id,p.owner_id FROM capture_url_previews p
          WHERE p.status='pending' AND (p.lease_until IS NULL OR p.lease_until<=#{now})
          AND EXISTS(SELECT 1 FROM captures c WHERE c.id=p.capture_id AND c.owner_id=p.owner_id AND c.trashed_at IS NULL AND c.source_url IS NOT NULL)
          ORDER BY p.queued_at,p.capture_id FOR UPDATE SKIP LOCKED LIMIT 1)
          UPDATE capture_url_previews p SET lease_id=#{lease},lease_until=#{until}
          FROM next_job n WHERE p.capture_id=n.capture_id AND p.owner_id=n.owner_id
          RETURNING p.capture_id,p.owner_id,(SELECT c.source_url FROM captures c WHERE c.id=p.capture_id AND c.owner_id=p.owner_id) AS source_url,p.lease_id
          """,
      affectData = true)
  PreviewJob claim(
      @Param("lease") String lease, @Param("now") Instant now, @Param("until") Instant until);

  @Update(
      """
      UPDATE capture_url_previews p SET status=#{status},metadata=CAST(#{metadata,jdbcType=VARCHAR} AS jsonb),
      error_code=#{error,jdbcType=VARCHAR},checked_at=#{checked},lease_id=NULL,lease_until=NULL
      WHERE p.owner_id=#{owner} AND p.capture_id=#{id} AND p.lease_id=#{lease} AND p.status='pending'
      AND EXISTS(SELECT 1 FROM captures c WHERE c.id=p.capture_id AND c.owner_id=p.owner_id AND c.trashed_at IS NULL)
      """)
  int complete(
      @Param("owner") String owner,
      @Param("id") String id,
      @Param("lease") String lease,
      @Param("status") String status,
      @Param("metadata") String metadata,
      @Param("error") String error,
      @Param("checked") Instant checked);

  /**
   * @param captureId 归属卡片
   * @param status 真实任务状态
   * @param metadata 可选真实JSON声明
   * @param errorCode 固定失败原因
   * @param checkedAt 完成时间
   */
  record Row(
      String captureId, String status, String metadata, String errorCode, Instant checkedAt) {}
}
