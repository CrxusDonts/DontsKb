package com.donts.backend.capture.infrastructure.persistence;

import com.donts.backend.capture.domain.model.CaptureQuery;
import java.util.List;
import org.apache.ibatis.annotations.Arg;
import org.apache.ibatis.annotations.ConstructorArgs;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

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
        WHERE l.owner_id = c.owner_id AND l.capture_id = c.id), '[]'::jsonb)::text AS document_ids_json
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
      <if test="query.q != ''">
        AND strpos(lower(concat_ws(' ', c.user_title, c.note, c.raw_text, c.source_url)), lower(#{query.q})) > 0
      </if>
      """;

  @Select("SELECT id FROM identity_accounts WHERE id = #{ownerId} FOR NO KEY UPDATE")
  String lockOwner(@Param("ownerId") String ownerId);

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
  @ConstructorArgs({
    @Arg(column = "request_hash", javaType = String.class),
    @Arg(column = "snapshot_json", javaType = String.class)
  })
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
}
