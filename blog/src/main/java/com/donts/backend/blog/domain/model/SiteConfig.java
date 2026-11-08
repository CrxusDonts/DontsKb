package com.donts.backend.blog.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.List;

/**
 * 可编辑的站点资料；About继续使用公开版本化正文契约。
 *
 * @param siteKey       匿名路由的稳定标识
 * @param name          站点名称
 * @param tagline       简短标语
 * @param role          个人身份说明
 * @param introduction  个人简介
 * @param about         关于页正文
 * @param avatarAssetId 可选私有头像资源
 * @param links         公开外部链接
 */
public record SiteConfig(
    String siteKey,
    String name,
    String tagline,
    String role,
    String introduction,
    DocumentContent about,
    String avatarAssetId,
    List<SiteLink> links) {
  public SiteConfig {
    PublishingRules.slug(siteKey);
    PublishingRules.text(name, 100, false);
    PublishingRules.text(tagline, 200, true);
    PublishingRules.text(role, 100, true);
    PublishingRules.text(introduction, 1000, true);
    if (about == null || links == null || links.size() > 10) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (avatarAssetId != null) {
      PublishingRules.uuid(avatarAssetId);
    }
    links = List.copyOf(links);
  }

  /**
   * 站点的明确外部链接，不接受脚本或应用凭据地址。
   *
   * @param label 显示文字
   * @param url   HTTP(S)目标
   */
  public record SiteLink(String label, String url) {
    public SiteLink {
      PublishingRules.text(label, 50, false);
      PublishingRules.httpUrl(url);
    }
  }
}
