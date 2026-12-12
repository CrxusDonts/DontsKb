package com.donts.backend.knowledge.api;

import com.donts.backend.common.dto.SearchAfter;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 知识搜索的公开读取契约，跨应用搜索只依赖此入口。
 */
public interface KnowledgeSearchApi {
  List<SearchHit> search(String ownerId, Query query);

  /**
   * 所有筛选均实际参与查询，不接受被静默忽略的参数。
   *
   * @param q              字面子串，1..200码点
   * @param tag            可选的完整标签名称，忽略大小写
   * @param rootDocumentId 可选的归属活动页面，包含其完整活动子树
   * @param updatedAfter   可选的更新时间严格下界
   * @param after          稳定排序游标边界
   * @param limit          最多101条，供调用方判断下一页
   */
  @Builder
  record Query(
      String q,
      String tag,
      String rootDocumentId,
      Instant updatedAfter,
      SearchAfter after,
      int limit) {}

  /**
   * 包含实际块定位的文档搜索结果。
   *
   * @param documentId    文档标识
   * @param title         当前标题
   * @param snippet       最多180码点上下文
   * @param sourceBlockId 实际命中的正文块，标题或标签匹配可为空
   * @param matchedBy     title、tag或body
   * @param score         与匹配来源一致的优先级3、2或1
   * @param revision 搜索命中时观察到的修订号
   * @param updatedAt     当前文档更新时间
   */
  @Builder
  record SearchHit(
      String documentId,
      String title,
      String snippet,
      String sourceBlockId,
      String matchedBy,
      int score,
      Instant updatedAt,
      long revision) {}
}
