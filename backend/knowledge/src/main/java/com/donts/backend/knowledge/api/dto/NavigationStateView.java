package com.donts.backend.knowledge.api.dto;

import java.util.List;

/**
 * 个人导航状态快照（收藏列表与最近访问列表）。
 *
 * @param favorites 按收藏时刻倒序的全部活动收藏页面
 * @param recent    按访问时刻倒序的最近访问活动页面
 */
public record NavigationStateView(
    List<NavigationItemView> favorites, List<NavigationItemView> recent) {
  public NavigationStateView {
    favorites = favorites == null ? List.of() : List.copyOf(favorites);
    recent = recent == null ? List.of() : List.copyOf(recent);
  }
}
