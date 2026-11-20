package com.donts.backend.capture.infrastructure.persistence;

import com.donts.backend.capture.domain.model.CaptureQuery;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
public interface CaptureMapper {
  /**
   * 同一次卡片查询的材料和引用快照，聚合引用避免 HTTP 列表形成逐卡片 SQL 查询。
   */
  String COLUMNS =
      """
      c.id, c.owner_id, c.kind, c.source, c.raw_text, c.source_url, c.user_title, c.note,
      c.organization_state, c.archived_from, c.revision, c.trashed_at, c.created_at, c.updated_at,
      COALESCE((SELECT jsonb_agg(a.asset_id ORDER BY a.position) FROM capture_assets a
        WHERE a.owner_id = c.owner_id AND a.capture_id = c.id), '[]'::jsonb)::text AS asset_ids_json,
      COALESCE((SELECT jsonb_agg(l.document_id ORDER BY l.document_id) FROM capture_document_links l
        WHERE l.owner_id = c.owner_id AND l.capture_id = c.id), '[]'::jsonb)::text AS document_ids_json,
      COALESCE((SELECT jsonb_agg(t.name ORDER BY lower(t.name), t.name) FROM capture_tag_links tl
        JOIN capture_tags t ON t.id = tl.tag_id AND t.owner_id = tl.owner_id
        WHERE tl.owner_id = c.owner_id AND tl.capture_id = c.id), '[]'::jsonb)::text AS tags_json
      """;

  /**
   * 总数和当前页共用的严格归属、回收与字面子串筛选；所有值均使用绑定参数。
   */
  String FILTER =
      """
      WHERE c.owner_id = #{ownerId}
      <choose>
        <when test="query.trashed">AND c.trashed_at IS NOT NULL</when>
        <otherwise>AND c.trashed_at IS NULL</otherwise>
      </choose>
      <if test="query.organizationState != null">AND c.organization_state = #{query.organizationState.code}</if>
      <if test="query.kind != null">AND c.kind = #{query.kind.code}</if>
      <if test="query.source != null">AND c.source = #{query.source.code}</if>
      <if test="query.tag != null">
        AND EXISTS (
          SELECT 1 FROM capture_tag_links tl
          JOIN capture_tags t ON t.id = tl.tag_id AND t.owner_id = tl.owner_id
          WHERE tl.owner_id = c.owner_id AND tl.capture_id = c.id AND lower(t.name) = lower(#{query.tag})
        )
      </if>
      <if test="query.q != ''">
        AND (
          strpos(lower(concat_ws(' ', c.user_title, c.note, c.raw_text, c.source_url)), lower(#{query.q})) > 0
          OR EXISTS (
            SELECT 1 FROM capture_tag_links tl
            JOIN capture_tags t ON t.id = tl.tag_id AND t.owner_id = tl.owner_id
            WHERE tl.owner_id = c.owner_id AND tl.capture_id = c.id AND strpos(lower(t.name), lower(#{query.q})) > 0
          )
        )
      </if>
      """;

  @Select(
      "SELECT "
          + COLUMNS
          + " FROM captures c WHERE c.owner_id = #{ownerId} AND c.id = #{captureId}")
  CaptureRow findOwned(@Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Select("<script>SELECT count(*) FROM captures c " + FILTER + "</script>")
  long countOwned(@Param("ownerId") String ownerId, @Param("query") CaptureQuery query);

  @Select(
      "<script>SELECT "
          + COLUMNS
          + " FROM captures c "
          + FILTER
          + " ORDER BY c.created_at DESC, c.id DESC LIMIT #{query.pageSize} OFFSET"
          + " #{query.offset}</script>")
  List<CaptureRow> listOwned(@Param("ownerId") String ownerId, @Param("query") CaptureQuery query);

  @Insert(
      """
      INSERT INTO captures (id, owner_id, kind, source, raw_text, source_url, source_hostname, user_title, note,
        organization_state, archived_from, revision, trashed_at, created_at, updated_at)
      VALUES (#{id}, #{ownerId}, #{kind}, #{source}, #{rawText}, #{sourceUrl,jdbcType=VARCHAR}, #{sourceHostname,jdbcType=VARCHAR},
        #{userTitle,jdbcType=VARCHAR}, #{note,jdbcType=VARCHAR}, #{organizationState},
        #{archivedFrom,jdbcType=VARCHAR}, #{revision}, #{trashedAt,jdbcType=TIMESTAMP_WITH_TIMEZONE},
        #{createdAt}, #{updatedAt})
      """)
  int insert(CaptureRow row);

  @Update(
      """
      UPDATE captures SET user_title = #{row.userTitle,jdbcType=VARCHAR}, note = #{row.note,jdbcType=VARCHAR},
        organization_state = #{row.organizationState}, archived_from = #{row.archivedFrom,jdbcType=VARCHAR},
        revision = #{row.revision}, trashed_at = #{row.trashedAt,jdbcType=TIMESTAMP_WITH_TIMEZONE}, updated_at = #{row.updatedAt}
      WHERE owner_id = #{row.ownerId} AND id = #{row.id} AND revision = #{baseRevision}
      """)
  int update(@Param("row") CaptureRow row, @Param("baseRevision") long baseRevision);

  @Insert(
      """
      <script>INSERT INTO capture_assets (owner_id, capture_id, asset_id, position) VALUES
      <foreach collection="assetIds" item="id" index="position" separator=",">
        (#{ownerId}, #{captureId}, #{id}, #{position})
      </foreach></script>
      """)
  int insertAssets(
      @Param("ownerId") String ownerId,
      @Param("captureId") String captureId,
      @Param("assetIds") List<String> assetIds);

  @Delete(
      "DELETE FROM capture_document_links WHERE owner_id = #{ownerId} AND capture_id ="
          + " #{captureId}")
  int deleteDocumentLinks(@Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Insert(
      """
      <script>INSERT INTO capture_document_links (owner_id, capture_id, document_id) VALUES
      <foreach collection="documentIds" item="id" separator=",">
        (#{ownerId}, #{captureId}, #{id})
      </foreach></script>
      """)
  int insertDocumentLinks(
      @Param("ownerId") String ownerId,
      @Param("captureId") String captureId,
      @Param("documentIds") List<String> documentIds);

  @Select(
      """
      SELECT request_hash, snapshot::text AS snapshot_json FROM capture_creation_receipts
      WHERE owner_id = #{ownerId} AND operation_id = #{operationId}
      """)
  @Arg(column = "request_hash", javaType = String.class)
  @Arg(column = "snapshot_json", javaType = String.class)
  CaptureReceiptRow findCreation(
      @Param("ownerId") String ownerId, @Param("operationId") String operationId);

  @Insert(
      """
      INSERT INTO capture_creation_receipts (owner_id, operation_id, capture_id, request_hash, snapshot)
      VALUES (#{ownerId}, #{operationId}, #{captureId}, #{requestHash}, CAST(#{snapshotJson} AS jsonb))
      """)
  int recordCreation(
      @Param("ownerId") String ownerId,
      @Param("operationId") String operationId,
      @Param("captureId") String captureId,
      @Param("requestHash") String requestHash,
      @Param("snapshotJson") String snapshotJson);

  @Select(
      """
      <script>
      SELECT id, name FROM capture_tags
      WHERE owner_id = #{ownerId} AND lower(name) IN
      <foreach collection="lowerNames" item="lowerName" open="(" separator="," close=")">
        #{lowerName}
      </foreach>
      </script>
      """)
  @Arg(column = "id", javaType = String.class)
  @Arg(column = "name", javaType = String.class)
  List<CaptureTagRow> findTagsByLowerNames(
      @Param("ownerId") String ownerId, @Param("lowerNames") List<String> lowerNames);

  @Insert(
      """
      INSERT INTO capture_tags (id, owner_id, name, created_at)
      VALUES (#{id}, #{ownerId}, #{name}, #{createdAt})
      ON CONFLICT (owner_id, lower(name)) DO NOTHING
      """)
  int insertTagIgnoreConflict(
      @Param("id") String id,
      @Param("ownerId") String ownerId,
      @Param("name") String name,
      @Param("createdAt") Instant createdAt);

  @Delete("DELETE FROM capture_tag_links WHERE owner_id = #{ownerId} AND capture_id = #{captureId}")
  int deleteTagLinks(@Param("ownerId") String ownerId, @Param("captureId") String captureId);

  @Insert(
      """
      <script>INSERT INTO capture_tag_links (owner_id, capture_id, tag_id, created_at) VALUES
      <foreach collection="tagIds" item="tagId" separator=",">
        (#{ownerId}, #{captureId}, #{tagId}, #{createdAt})
      </foreach></script>
      """)
  int insertTagLinks(
      @Param("ownerId") String ownerId,
      @Param("captureId") String captureId,
      @Param("tagIds") List<String> tagIds,
      @Param("createdAt") Instant createdAt);

  @Select(
      """
      SELECT t.name, count(tl.capture_id) AS count
      FROM capture_tags t
      JOIN capture_tag_links tl ON tl.tag_id = t.id AND tl.owner_id = t.owner_id
      JOIN captures c ON c.id = tl.capture_id AND c.owner_id = tl.owner_id
      WHERE t.owner_id = #{ownerId} AND c.trashed_at IS NULL
      GROUP BY t.id, t.name
      ORDER BY count DESC, lower(t.name) ASC, t.name ASC
      LIMIT #{limit}
      """)
  @Arg(column = "name", javaType = String.class)
  @Arg(column = "count", javaType = long.class)
  List<CaptureTagCountRow> listTagCounts(
      @Param("ownerId") String ownerId, @Param("limit") int limit);

  @Select(
      """
      SELECT c.id, c.kind, c.raw_text, c.source_url, c.user_title, c.organization_state, c.created_at
      FROM captures c
      WHERE c.owner_id = #{ownerId}
        AND c.trashed_at IS NULL
        AND c.source_url = #{sourceUrl}
        AND c.id <> #{excludeCaptureId}
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT #{limit}
      """)
  List<DuplicateCaptureRow> listDuplicateCapturesByUrl(
      @Param("ownerId") String ownerId,
      @Param("sourceUrl") String sourceUrl,
      @Param("excludeCaptureId") String excludeCaptureId,
      @Param("limit") int limit);
}
