package com.donts.backend.publishing.domain.tag.model;

import java.util.List;

/**
 * 私有发布资料的完整标签目录读值。
 * @param name 同slug名称的稳定代表值
 * @param slug 聚合标签路径
 * @param names 同slug出现的全部名称
 * @param count 包含该slug的草稿资料数量
 */
public record ManagementTag(String name, String slug, List<String> names, long count) {
  public ManagementTag {
    names = List.copyOf(names);
  }
}
