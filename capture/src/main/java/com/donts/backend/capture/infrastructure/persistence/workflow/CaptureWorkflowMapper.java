package com.donts.backend.capture.infrastructure.persistence.workflow;

import java.time.Instant;
import org.apache.ibatis.annotations.Arg;
import org.apache.ibatis.annotations.ConstructorArgs;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface CaptureWorkflowMapper {
  @Select(
      """
      SELECT request_hash, payload::text AS payload_json
      FROM capture_document_previews WHERE owner_id = #{ownerId} AND operation_id = #{operationId}
      """)
  @ConstructorArgs({
    @Arg(column = "request_hash", javaType = String.class),
    @Arg(column = "payload_json", javaType = String.class)
  })
  CaptureWorkflowRow findPreview(
      @Param("ownerId") String ownerId, @Param("operationId") String operationId);

  @Insert(
      """
      INSERT INTO capture_document_previews (owner_id, operation_id, request_hash, payload, expires_at)
      VALUES (#{ownerId}, #{operationId}, #{requestHash}, CAST(#{payloadJson} AS jsonb), #{expiresAt})
      """)
  int insertPreview(
      @Param("ownerId") String ownerId,
      @Param("operationId") String operationId,
      @Param("requestHash") String requestHash,
      @Param("payloadJson") String payloadJson,
      @Param("expiresAt") Instant expiresAt);

  @Select(
      """
      SELECT request_hash, result::text AS payload_json
      FROM capture_workflow_receipts
      WHERE owner_id = #{ownerId} AND operation_id = #{operationId} AND kind = #{kind}
      """)
  @ConstructorArgs({
    @Arg(column = "request_hash", javaType = String.class),
    @Arg(column = "payload_json", javaType = String.class)
  })
  CaptureWorkflowRow findReceipt(
      @Param("ownerId") String ownerId,
      @Param("operationId") String operationId,
      @Param("kind") String kind);

  @Insert(
      """
      INSERT INTO capture_workflow_receipts (owner_id, operation_id, kind, request_hash, document_id, result)
      VALUES (#{ownerId}, #{operationId}, #{kind}, #{requestHash}, #{documentId,jdbcType=VARCHAR}, CAST(#{payloadJson} AS jsonb))
      """)
  int insertReceipt(
      @Param("ownerId") String ownerId,
      @Param("operationId") String operationId,
      @Param("kind") String kind,
      @Param("requestHash") String requestHash,
      @Param("documentId") String documentId,
      @Param("payloadJson") String payloadJson);
}
