package com.donts.backend.blog.domain.model;

import java.time.Instant;

/**
 * 发布或撤回的幂等回执。
 *
 * @param ownerId     站点或文章标识
 * @param revision    最新管理修订
 * @param versionId   不可变版本标识
 * @param version     版本序号
 * @param status      published或withdrawn
 * @param url         公开路径或空值
 * @param publishedAt 发布时刻或空值
 */
public record PublicationReceipt(
    String ownerId,
    long revision,
    String versionId,
    long version,
    String status,
    String url,
    Instant publishedAt) {
  /**
   * 当前主体已公开。
   */
  public static final String STATUS_PUBLISHED = "published";

  /**
   * 当前主体已撤回。
   */
  public static final String STATUS_WITHDRAWN = "withdrawn";
}
