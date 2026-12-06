package com.donts.backend.knowledge.infrastructure.persistence.operation;

import java.time.Instant;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * 知识库与离线交换统一幂等操作表的公共维护映射。
 */
@Mapper
public interface KnowledgeOperationMapper {
  String SCOPE_DOCUMENT_CREATE = "document_create";
  String SCOPE_CONTENT_EDIT = "content_edit";
  String SCOPE_EXCHANGE_IMPORT = "exchange_import";

  /**
   * 清理早于截止时间的已完成或已失败幂等回执，保留进行中的离线导入作业。
   *
   * @param cutoff 过期截止时间（早于该时刻的记录将被清理）
   * @return 删除的记录数
   */
  @Delete(
      """
      DELETE FROM knowledge_operations
      WHERE created_at < #{cutoff}
        AND NOT (scope = 'exchange_import' AND COALESCE(receipt->>'state', '') = 'uploading')
      """)
  int pruneExpiredBefore(@Param("cutoff") Instant cutoff);
}
