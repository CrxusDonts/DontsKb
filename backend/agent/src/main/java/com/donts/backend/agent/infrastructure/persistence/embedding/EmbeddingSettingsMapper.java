package com.donts.backend.agent.infrastructure.persistence.embedding;

import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** 账号级语义检索 Embedding 配置 MyBatis Mapper。 */
@Mapper
public interface EmbeddingSettingsMapper {
  @Select(
      """
      SELECT owner_id, value::text AS value_json, revision, updated_at
      FROM agent_account_settings
      WHERE owner_id = #{ownerId} AND setting_type = 'embedding'
      """)
  SettingsRow find(@Param("ownerId") String ownerId);

  @Select(
      """
      SELECT owner_id
      FROM agent_account_settings
      WHERE setting_type = 'embedding' AND (value->>'enabled')::boolean = true
      ORDER BY updated_at DESC
      """)
  List<String> listEnabledOwners();

  @Select(
      """
      SELECT count(*)
      FROM agent_account_settings
      WHERE owner_id = #{ownerId}
        AND setting_type = 'embedding'
        AND (value->>'enabled')::boolean = true
        AND value->>'providerId' = #{providerId}
      """)
  int countActiveProviderUsage(
      @Param("ownerId") String ownerId, @Param("providerId") String providerId);

  @Insert(
      """
      INSERT INTO agent_account_settings(owner_id, setting_type, value, revision)
      VALUES(#{ownerId}, 'embedding', CAST(#{valueJson} AS jsonb), 1)
      ON CONFLICT (owner_id, setting_type) DO NOTHING
      """)
  void initialize(@Param("ownerId") String ownerId, @Param("valueJson") String valueJson);

  @Update(
      """
      UPDATE agent_account_settings
      SET value = CAST(#{valueJson} AS jsonb),
          revision = revision + 1,
          updated_at = clock_timestamp()
      WHERE owner_id = #{ownerId}
        AND setting_type = 'embedding'
        AND revision = #{baseRevision}
      """)
  int update(
      @Param("ownerId") String ownerId,
      @Param("baseRevision") long baseRevision,
      @Param("valueJson") String valueJson);

  @Select(
      """
      SELECT receipt::text
      FROM agent_idempotency_operations
      WHERE owner_id = #{ownerId}
        AND scope = 'embedding_settings'
        AND scope_key = ''
        AND operation_id = #{operationId}
        AND fingerprint = #{fingerprint}
      """)
  String operationReceipt(
      @Param("ownerId") String ownerId,
      @Param("operationId") String operationId,
      @Param("fingerprint") String fingerprint);

  @Select(
      """
      SELECT count(*)
      FROM agent_idempotency_operations
      WHERE owner_id = #{ownerId}
        AND scope = 'embedding_settings'
        AND scope_key = ''
        AND operation_id = #{operationId}
      """)
  int countOperation(@Param("ownerId") String ownerId, @Param("operationId") String operationId);

  @Insert(
      """
      INSERT INTO agent_idempotency_operations(owner_id, scope, scope_key, operation_id, fingerprint, receipt)
      VALUES(#{ownerId}, 'embedding_settings', '', #{operationId}, #{fingerprint}, CAST(#{receiptJson} AS jsonb))
      """)
  void recordOperation(
      @Param("ownerId") String ownerId,
      @Param("operationId") String operationId,
      @Param("fingerprint") String fingerprint,
      @Param("receiptJson") String receiptJson);

  /**
   * 语义检索配置行投影。
   *
   * @param ownerId 所属账号标识
   * @param valueJson 强类型配置 JSONB 载荷
   * @param revision 乐观锁版本号
   * @param updatedAt 最近更新时间
   */
  record SettingsRow(String ownerId, String valueJson, long revision, Instant updatedAt) {}
}
