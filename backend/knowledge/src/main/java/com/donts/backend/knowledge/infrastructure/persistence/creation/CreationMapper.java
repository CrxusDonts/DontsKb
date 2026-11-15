package com.donts.backend.knowledge.infrastructure.persistence.creation;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface CreationMapper {
  @Select(
      """
      SELECT request_hash, receipt_json::text AS receipt_json
      FROM knowledge_document_creations WHERE owner_id = #{ownerId} AND operation_id = #{operationId}
      """)
  CreationRow findOwned(@Param("ownerId") String ownerId, @Param("operationId") String operationId);

  @Insert(
      """
      INSERT INTO knowledge_document_creations(owner_id, operation_id, request_hash, document_id, receipt_json)
      VALUES (#{ownerId}, #{operationId}, #{requestHash}, #{documentId}, CAST(#{receiptJson} AS jsonb))
      """)
  void insert(CreationRow row);
}
