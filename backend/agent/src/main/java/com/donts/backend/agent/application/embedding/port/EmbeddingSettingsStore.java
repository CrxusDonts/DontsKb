package com.donts.backend.agent.application.embedding.port;

import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsRecord;
import java.util.List;
import java.util.Optional;

/** 账号级语义检索 Embedding 配置持久化端口。 */
public interface EmbeddingSettingsStore {
  /** 在当前事务内获取账号级咨询锁并校验账号存在。 */
  default boolean lockOwner(String ownerId) {
    return true;
  }

  /** 查询指定账号的 Embedding 配置，不存在时返回空。 */
  Optional<EmbeddingSettingsRecord> find(String ownerId);

  /** 列出当前已启用语义检索的账号标识集合，供后台向量化 Worker 轮询。 */
  List<String> listEnabledOwners();

  /** 判断指定服务商是否正被当前账号启用的语义检索引用。 */
  boolean isProviderInUse(String ownerId, String providerId);

  /** 初始化默认禁用记录（幂等）。 */
  void initialize(String ownerId);

  /** 基于乐观锁修订号更新配置，返回受影响行数。 */
  int update(
      String ownerId,
      long baseRevision,
      boolean enabled,
      String providerId,
      String modelName,
      Integer dimensions);

  /** 按操作标识与请求指纹查询已有幂等回执 JSON。 */
  Optional<String> operationReceipt(String ownerId, String operationId, String fingerprint);

  /** 判断同一操作标识是否已被使用。 */
  boolean operationUsed(String ownerId, String operationId);

  /** 记录幂等操作指纹与响应回执 JSON。 */
  void recordOperation(String ownerId, String operationId, String fingerprint, String receiptJson);
}
