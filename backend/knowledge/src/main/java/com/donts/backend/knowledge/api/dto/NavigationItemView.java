package com.donts.backend.knowledge.api.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 个人导航（收藏与最近访问）中的活动页面摘要。
 *
 * @param id        文档标识
 * @param title     当前标题
 * @param revision  当前正文修订
 * @param updatedAt 正文更新时间
 * @param parentId  父文档标识，null 表示根节点
 * @param position  同级从 0 开始的位置
 * @param visitedAt 最近访问时刻，未访问时为 null
 */
@Builder
public record NavigationItemView(
    String id,
    String title,
    long revision,
    Instant updatedAt,
    String parentId,
    int position,
    Instant visitedAt) {}
