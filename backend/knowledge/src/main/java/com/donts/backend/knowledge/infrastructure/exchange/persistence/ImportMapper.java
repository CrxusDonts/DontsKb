package com.donts.backend.knowledge.infrastructure.exchange.persistence;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface ImportMapper {
  @Select(
      """
      SELECT receipt::text
      FROM knowledge_operations
      WHERE owner_id = #{owner}
        AND scope = 'exchange_import'
        AND scope_key = ''
        AND operation_id = #{id}
      """)
  String find(@Param("owner") String owner, @Param("id") String id);

  @Insert(
      """
      INSERT INTO knowledge_operations(owner_id, scope, scope_key, operation_id, receipt)
      VALUES (#{owner}, 'exchange_import', '', #{id}, CAST(#{payload} AS jsonb))
      """)
  int insert(
      @Param("owner") String owner, @Param("id") String id, @Param("payload") String payload);

  @Update(
      """
      UPDATE knowledge_operations
      SET receipt = CAST(#{payload} AS jsonb)
      WHERE owner_id = #{owner}
        AND scope = 'exchange_import'
        AND scope_key = ''
        AND operation_id = #{id}
      """)
  int update(
      @Param("owner") String owner, @Param("id") String id, @Param("payload") String payload);
}
