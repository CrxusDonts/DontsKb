package com.donts.backend.blog.application.dto;

import com.donts.backend.blog.domain.model.SiteConfig.SiteLink;
import java.util.List;
import lombok.Builder;

/**
 * 当前已公开站点。
 *
 * @param siteKey      公开站点标识
 * @param name         名称
 * @param tagline      标语
 * @param role         身份说明
 * @param introduction 简介
 * @param aboutHtml    安全关于页投影
 * @param avatar       公开媒体路径
 * @param links        外部链接
 * @param version      站点公开版本
 */
@Builder
public record PublicBlogSite(
    String siteKey,
    String name,
    String tagline,
    String role,
    String introduction,
    String aboutHtml,
    String avatar,
    List<SiteLink> links,
    long version) {}
