package com.donts.backend.knowledge.domain.navigationstate.service;

import com.donts.backend.knowledge.domain.navigationstate.model.NavigationItem;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationSnapshot;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationStateEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.service.DocumentTree;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public final class PersonalNavigation {
  /**
   * 最近访问最多返回二十篇，收藏列表则保留完整有界页面树内的全部收藏。
   */
  public static final int RECENT_LIMIT = 20;

  private PersonalNavigation() {}

  public static NavigationSnapshot from(List<NavigationStateEntry> entries) {
    // 1. 使用与页面树相同的规范化规则，还原隐式根与同级连续位置。
    List<NavigationEntry> treeEntries =
        entries.stream()
            .map(
                entry ->
                    new NavigationEntry(
                        entry.id(), entry.title(), entry.parentId(), entry.position()))
            .toList();
    List<NavigationNode> nodes = new DocumentTree(treeEntries).nodes();
    Map<String, NavigationNode> positions = new HashMap<>();
    for (NavigationNode node : nodes) {
      positions.put(node.id(), node);
    }

    // 2. 收藏和访问分别排序；时间相同按标识倒序，避免结果随数据库执行计划跳动。
    Comparator<NavigationStateEntry> favoriteOrder =
        Comparator.comparing(NavigationStateEntry::favoritedAt)
            .reversed()
            .thenComparing(NavigationStateEntry::id, Comparator.reverseOrder());
    Comparator<NavigationStateEntry> recentOrder =
        Comparator.comparing(NavigationStateEntry::visitedAt)
            .reversed()
            .thenComparing(NavigationStateEntry::id, Comparator.reverseOrder());
    List<NavigationItem> favorites =
        entries.stream()
            .filter(entry -> entry.favoritedAt() != null)
            .sorted(favoriteOrder)
            .map(entry -> item(entry, positions.get(entry.id())))
            .toList();
    List<NavigationItem> recent =
        entries.stream()
            .filter(entry -> entry.visitedAt() != null)
            .sorted(recentOrder)
            .limit(RECENT_LIMIT)
            .map(entry -> item(entry, positions.get(entry.id())))
            .toList();
    return new NavigationSnapshot(favorites, recent);
  }

  private static NavigationItem item(NavigationStateEntry entry, NavigationNode node) {
    return new NavigationItem(
        entry.id(),
        entry.title(),
        entry.revision(),
        entry.updatedAt(),
        node.parentId(),
        node.position(),
        entry.visitedAt());
  }
}
