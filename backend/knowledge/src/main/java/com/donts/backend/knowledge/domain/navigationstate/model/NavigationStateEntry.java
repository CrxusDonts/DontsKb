package com.donts.backend.knowledge.domain.navigationstate.model;

import java.time.Instant;

/**
 * 同一查询快照中的活动文档、页面位置和个人导航状态，按创建时刻及标识排序。
 *
 * @param id          文档标识
 * @param title       当前标题
 * @param revision    当前正文修订
 * @param updatedAt   正文最后更新时间
 * @param parentId    父文档标识，null 表示根
 * @param position    已保存位置，null 表示隐式根
 * @param favoritedAt 收藏时刻，null 表示未收藏
 * @param visitedAt   最后访问时刻，null 表示尚未访问
 */
public record NavigationStateEntry(
    String id,
    String title,
    long revision,
    Instant updatedAt,
    String parentId,
    Integer position,
    Instant favoritedAt,
    Instant visitedAt) {}
