package com.donts.backend.blog.domain.model;

/**
 * 站点草稿与当前公开版本指针。
 *
 * @param id               站点标识
 * @param ownerId          私有归属
 * @param revision         管理CAS修订
 * @param draft            草稿资料
 * @param currentVersionId 当前公开版本，空值表示未公开
 */
public record SiteRecord(
    String id, String ownerId, long revision, SiteConfig draft, String currentVersionId) {}
