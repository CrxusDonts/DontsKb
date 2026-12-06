package com.donts.backend.agent.infrastructure.persistence.embedding;

import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsRecord;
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
      SELECT owner_id, enabled, provider_id, model_name, dimensions, revision, updated_at
      FROM agent_embedding_settings
      WHERE owner_id = #{ownerId}
      """)
  EmbeddingSettingsRecord find(@Param("ownerId") String ownerId);

  @Select(
      "SELECT owner_id FROM agent_embedding_settings WHERE enabled = true ORDER BY updated_at DESC")
  List<String> listEnabledOwners();

  @Select(
      """
      SELECT count(*)
      FROM agent_embedding_settings
      WHERE owner_id = #{ownerId} AND enabled = true AND provider_id = #{providerId}
      """)
  int countActiveProviderUsage(
      @Param("ownerId") String ownerId, @Param("providerId") String providerId);

  @Insert(
      "INSERT INTO agent_embedding_settings(owner_id) VALUES(#{ownerId}) ON CONFLICT DO NOTHING")
  void initialize(@Param("ownerId") String ownerId);

  @Update(
      """
      UPDATE agent_embedding_settings
      SET enabled = #{enabled},
          provider_id = CAST(#{providerId} AS varchar(36)),
          model_name = CAST(#{modelName} AS varchar(200)),
          dimensions = CAST(#{dimensions} AS integer),
          revision = revision + 1,
          updated_at = clock_timestamp()
      WHERE owner_id = #{ownerId} AND revision = #{baseRevision}
      """)
  int update(
      @Param("ownerId") String ownerId,
      @Param("baseRevision") long baseRevision,
      @Param("enabled") boolean enabled,
      @Param("providerId") String providerId,
      @Param("modelName") String modelName,
      @Param("dimensions") Integer dimensions);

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
}
