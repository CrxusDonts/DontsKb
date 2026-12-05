package com.donts.backend.agent.application.material.dto;

import org.apache.commons.lang3.StringUtils;

/**
 * 统一材料卡片内的单条结构化来源条目。
 *
 * @param title   条目可读标题，可空（最多 160 个 UTF-16 单位）
 * @param url     安全公开链接（仅允许 http/https），可空
 * @param domain  规范化来源域名，可空
 * @param snippet 条目纯文本摘要，可空（最多 240 个 UTF-16 单位，不含裸 JSON）
 */
public record MaterialCardItem(String title, String url, String domain, String snippet) {
  public MaterialCardItem {
    title = MaterialCardSanitizer.singleLine(title, MaterialCardSanitizer.MAX_ITEM_TITLE_LENGTH);
    url = MaterialCardSanitizer.safeHttpUrl(url);
    String resolvedDomain =
        StringUtils.isNotBlank(domain) ? domain : MaterialCardSanitizer.extractDomain(url);
    domain =
        MaterialCardSanitizer.singleLine(resolvedDomain, MaterialCardSanitizer.MAX_DOMAIN_LENGTH);
    snippet = MaterialCardSanitizer.summary(snippet, MaterialCardSanitizer.MAX_SUMMARY_LENGTH);
  }
}
