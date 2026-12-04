package com.donts.backend.knowledge.domain.reference.repository;

import com.donts.backend.knowledge.api.KnowledgeApi.DocumentReference;
import java.util.List;

/**
 * 面向应用层门面的文档引用批量查询与活跃文档共享锁端口，由持久化适配器实现。
 */
public interface DocumentReferenceLookup {
  /**
   * 批量读取指定账号名下已有文档摘要（含可识别标识与标题）。
   *
   * @param ownerId 可信账号标识
   * @param ids 待查询文档标识列表
   * @return 归属于该账号的文档摘要列表
   */
  List<DocumentReference> listOwnedDocuments(String ownerId, List<String> ids);

  /**
   * 在事务内按主键顺序锁定并确认目标文档全部活跃且归属指定账号。
   *
   * @param ownerId 可信账号标识
   * @param ids 待锁定文档标识列表
   * @return 全部确认存在的活跃文档摘要列表
   */
  List<DocumentReference> requireActiveDocuments(String ownerId, List<String> ids);
}
