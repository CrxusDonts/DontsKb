package com.donts.backend.capture.api.dto;

import lombok.Builder;

/**
 * 收集箱列表游标分页查询参数。
 *
 * @param view   列表视图（all / recent / pinned / archived / trashed / random），默认 all
 * @param kind   可选材料分类过滤（note / link / quote / image）
 * @param tag    可选标签精确筛选（忽略大小写）
 * @param query  可选字面关键字搜索
 * @param cursor 可选不透明分页游标
 * @param limit  可选单页数量上限（1..50，缺省为 24）
 */
@Builder
public record ListCapturesQuery(
    String view, String kind, String tag, String query, String cursor, Integer limit) {}
