package com.donts.backend.blog.domain.model;

import java.time.Instant;

/**
 * 发布草稿与当前公开指针，正文独立保存在版本中。
 *
 * @param id               文章标识
 * @param ownerId          私有归属
 * @param siteId           所属站点
 * @param sourceDocumentId 来源页面弱引用
 * @param revision         发布资料CAS修订
 * @param metadata         当前草稿
 * @param currentVersionId 当前公开版本
 * @param fixedSlug        首次发布冻结的路径
 * @param publishedAt      首次发布时间
 */
public record PostRecord(
    String id,
    String ownerId,
    String siteId,
    String sourceDocumentId,
    long revision,
    PostMetadata metadata,
    String currentVersionId,
    String fixedSlug,
    Instant publishedAt) {}
