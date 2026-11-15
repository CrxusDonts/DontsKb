package com.donts.backend.knowledge.domain.navigationstate.model;

import java.time.Instant;

/**
 * 收藏和最近访问共同使用的活动页面摘要。
 *
 * @param id        文档标识
 * @param title     当前标题
 * @param revision  当前正文修订
 * @param updatedAt 正文更新时间
 * @param parentId  规范化后的父文档，null 表示根
 * @param position  与页面树一致的同级零基位置
 * @param visitedAt 最近访问时刻，null 表示尚未访问
 */
public record NavigationItem(
    String id,
    String title,
    long revision,
    Instant updatedAt,
    String parentId,
    int position,
    Instant visitedAt) {}
