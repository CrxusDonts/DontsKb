package com.donts.backend.capture.api;

import com.donts.backend.common.dto.SearchAfter;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 全局搜索使用的收集公共查询，活动归属、排序与候选预算在提供方独立校验。
 */
public interface CaptureSearchApi {
  List<SearchHit> search(
      String ownerId, String q, Instant updatedAfter, SearchAfter after, int limit);

  /**
   * 不包含原始全文、owner 或内部存储参数的有界命中。
   *
   * @param captureId 卡片标识
   * @param kind      材料分类编码
   * @param title     最多 300 码点显示标题
   * @param snippet   最多 180 码点的命中字段摘要
   * @param sourceUrl 移除 query 和 fragment 的来源，可能为空
   * @param matchedBy title、note 或 raw
   * @param score     标题 3、备注 2、原文或来源站点 1
   * @param updatedAt 用户修改时间
   */
  @Builder
  record SearchHit(
      String captureId,
      String kind,
      String title,
      String snippet,
      String sourceUrl,
      String matchedBy,
      int score,
      Instant updatedAt) {}
}
