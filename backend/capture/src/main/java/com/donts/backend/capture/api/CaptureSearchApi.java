package com.donts.backend.capture.api;

import com.donts.backend.common.dto.SearchAfter;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 全局搜索使用的收集公共查询，活动归属、排序与候选预算在提供方独立校验。
 */
public interface CaptureSearchApi {
  /**
   * 按可信账号、字面子串、可选更新时间下界及游标检索未回收收集卡片。
   *
   * @param ownerId      可信账号标识
   * @param q            非空白查询关键字
   * @param updatedAfter 可选更新时刻下界
   * @param after        可选稳定排序边界
   * @param limit        最多返回候选条数（1..101）
   * @return 有界命中列表
   */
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
   * @param score     标题 3、追记/标签/AI摘要 2、原文/来源站点/网页正文 1
   * @param revision 搜索命中时观察到的修订号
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
      Instant updatedAt,
      long revision) {}
}
