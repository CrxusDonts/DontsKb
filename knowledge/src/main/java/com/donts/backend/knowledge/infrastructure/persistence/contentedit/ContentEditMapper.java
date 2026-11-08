package com.donts.backend.knowledge.infrastructure.persistence.contentedit;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface ContentEditMapper {
  @Select(
      """
      SELECT request_hash AS "requestHash", digest, result_json::text AS "resultJson"
      FROM knowledge_content_edits
      WHERE owner_id = #{ownerId} AND document_id = #{documentId} AND operation_id = #{operationId}
      """)
  StoredEdit find(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("operationId") String operationId);

  @Insert(
      """
      INSERT INTO knowledge_content_edits(owner_id, document_id, operation_id, request_hash, digest, result_json)
      VALUES (#{ownerId}, #{documentId}, #{operationId}, #{requestHash}, #{digest}, CAST(#{resultJson} AS jsonb))
      """)
  void insert(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("operationId") String operationId,
      @Param("requestHash") String requestHash,
      @Param("digest") String digest,
      @Param("resultJson") String resultJson);

  /**
   * 数据库读取的有界回执，不包含正文或凭据。
   *
   * @param requestHash 完整计划摘要
   * @param digest      候选一致性摘要
   * @param resultJson  首次成功结果JSON
   */
  record StoredEdit(String requestHash, String digest, String resultJson) {}
}
