package com.donts.backend.knowledge.domain.navigationstate.model;

import java.util.List;

/**
 * 个人导航的不可变读取结果。
 *
 * @param favorites 按收藏时刻倒序的全部活动收藏
 * @param recent    按访问时刻倒序的最近二十篇活动页面
 */
public record NavigationSnapshot(List<NavigationItem> favorites, List<NavigationItem> recent) {
  public NavigationSnapshot {
    favorites = List.copyOf(favorites);
    recent = List.copyOf(recent);
  }
}
