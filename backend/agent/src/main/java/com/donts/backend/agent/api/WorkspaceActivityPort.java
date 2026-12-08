package com.donts.backend.agent.api;

import java.time.LocalDate;
import java.util.List;
import lombok.Builder;

/**
 * 工作区活动摘要与按日明细的公开只读扩展端口；由 {@code backend-app} 提供薄适配器委托 {@code WorkspaceActivityService}，
 * 避免 {@code agent} 模块反向依赖装配层。
 */
public interface WorkspaceActivityPort {
  /**
   * 查询指定范围与时区下的工作区活动汇总。
   *
   * @param ownerId 归属账号标识
   * @param range 统计范围（7d | 30d | all）
   * @param timeZone IANA 时区名
   * @return 工作区活动汇总快照
   */
  ActivitySummaryView summary(String ownerId, String range, String timeZone);

  /**
   * 查询指定日期的工作区活动条目列表。
   *
   * @param ownerId 归属账号标识
   * @param date 目标自然日
   * @param timeZone IANA 时区名
   * @param page 页码（从 1 开始）
   * @return 分页活动条目
   */
  ActivityDayPageView day(String ownerId, LocalDate date, String timeZone, int page);

  /**
   * 工作区活动按日计数行。
   *
   * @param date 自然日
   * @param editedPages 当日编辑页面数
   * @param newCaptures 当日新建收集数
   * @param activeConversations 当日活跃会话数
   */
  record ActivityDayCount(
      LocalDate date, long editedPages, long newCaptures, long activeConversations) {}

  /**
   * 工作区活动汇总视图。
   *
   * @param from 起始自然日
   * @param to 截止自然日
   * @param editedPages 区间编辑页面总数
   * @param newCaptures 区间新建收集总数
   * @param activeDays 区间活跃天数
   * @param activeConversations 区间活跃会话数
   * @param modelRequests 模型调用总次数
   * @param knownTokens 已知 token 总量
   * @param unknownRequests 未记录 token 的调用次数
   * @param topModel 使用最多的模型名
   * @param days 按日活动计数列表
   */
  @Builder(toBuilder = true)
  record ActivitySummaryView(
      LocalDate from,
      LocalDate to,
      long editedPages,
      long newCaptures,
      int activeDays,
      long activeConversations,
      long modelRequests,
      Long knownTokens,
      long unknownRequests,
      String topModel,
      List<ActivityDayCount> days) {}

  /**
   * 单条工作区活动对象。
   *
   * @param kind 对象类型（document | capture | conversation）
   * @param id 对象标识
   * @param title 对象展示标题
   */
  record ActivityItemView(String kind, String id, String title) {}

  /**
   * 按日工作区活动分页视图。
   *
   * @param items 当前页活动条目列表
   * @param total 活动条目总数
   * @param page 当前页码
   * @param pageSize 每页条数
   */
  record ActivityDayPageView(List<ActivityItemView> items, long total, int page, int pageSize) {}
}
