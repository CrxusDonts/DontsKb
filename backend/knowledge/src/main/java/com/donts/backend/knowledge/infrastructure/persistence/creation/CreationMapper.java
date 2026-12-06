package com.donts.backend.knowledge.infrastructure.persistence.creation;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface CreationMapper {
  @Select(
      """
      SELECT request_hash, receipt::text AS receipt_json
      FROM knowledge_operations
      WHERE owner_id = #{ownerId}
        AND scope = 'document_create'
        AND scope_key = ''
        AND operation_id = #{operationId}
      """)
  CreationRow findOwned(@Param("ownerId") String ownerId, @Param("operationId") String operationId);

  @Insert(
      """
      INSERT INTO knowledge_operations(
        owner_id, scope, scope_key, operation_id, request_hash, document_id, receipt
      )
      VALUES (
        #{ownerId}, 'document_create', '', #{operationId},
        #{requestHash}, #{documentId}, CAST(#{receiptJson} AS jsonb)
      )
      """)
  void insert(CreationRow row);
}
