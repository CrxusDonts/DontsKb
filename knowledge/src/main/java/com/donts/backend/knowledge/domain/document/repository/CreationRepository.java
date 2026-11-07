package com.donts.backend.knowledge.domain.document.repository;

import com.donts.backend.knowledge.domain.document.model.CreationReceipt;
import java.util.Optional;

public interface CreationRepository {
  /**
   * 账号导航锁内读取幂等回执，操作标识在账号内唯一。
   */
  Optional<CreationReceipt> findOwned(String ownerId, String operationId);

  /**
   * 与文档、历史和树位置同事务写入不可变创建结果。
   */
  void insert(String ownerId, String operationId, CreationReceipt receipt);
}
