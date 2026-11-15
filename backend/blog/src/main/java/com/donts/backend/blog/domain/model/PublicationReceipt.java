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
   * 构造已发布状态的发布回执。
   *
   * @param ownerId     站点或文章标识
   * @param revision    最新管理修订
   * @param versionId   不可变版本标识
   * @param version     版本序号
   * @param url         公开访问路径
   * @param publishedAt 发布时刻
   * @return 已发布回执
   */
  public static PublicationReceipt published(
      String ownerId,
      long revision,
      String versionId,
      long version,
      String url,
      Instant publishedAt) {
    return new PublicationReceipt(
        ownerId,
        revision,
        versionId,
        version,
        PublicationStatus.PUBLISHED.getCode(),
        url,
        publishedAt);
  }

  /**
   * 构造已撤回状态的发布回执。
   *
   * @param ownerId   站点或文章标识
   * @param revision  最新管理修订
   * @param versionId 不可变版本标识或空值
   * @param version   版本序号
   * @return 已撤回回执
   */
  public static PublicationReceipt withdrawn(
      String ownerId, long revision, String versionId, long version) {
    return new PublicationReceipt(
        ownerId, revision, versionId, version, PublicationStatus.WITHDRAWN.getCode(), null, null);
  }

  /**
   * 将协议状态编码解析为强类型发布状态枚举。
   *
   * @return 发布状态枚举
   */
  public PublicationStatus statusEnum() {
    return PublicationStatus.fromCode(status);
  }
}
