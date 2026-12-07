package com.donts.backend.blog.application.share.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/**
 * 账号级分享管理列表项，附带源文档标题与活动状态。
 *
 * @param id 分享记录主键
 * @param documentId 源文档主键
 * @param documentTitle 源文档当前标题（原文档已删除时为空字符串）
 * @param documentActive 源文档是否处于活动状态（回收站或已删除时为 false）
 * @param token URL 安全随机令牌
 * @param url 完整可访问分享链接
 * @param enabled 是否开启对外访问
 * @param expired 当前时刻是否已过期
 * @param expiresAt 可选过期时刻，永久有效时显式为 null
 * @param revision 乐观锁修订号
 * @param createdAt 首次创建时间
 * @param updatedAt 最近更新时间
 */
@Builder
@JsonInclude(JsonInclude.Include.ALWAYS)
public record DocumentShareItem(
    String id,
    String documentId,
    String documentTitle,
    boolean documentActive,
    String token,
    String url,
    boolean enabled,
    boolean expired,
    Instant expiresAt,
    long revision,
    Instant createdAt,
    Instant updatedAt) {}
