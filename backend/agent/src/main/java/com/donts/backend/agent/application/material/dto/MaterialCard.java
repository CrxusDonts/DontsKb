package com.donts.backend.agent.application.material.dto;

import java.util.List;
import java.util.Objects;
import org.springframework.util.CollectionUtils;

/**
 * 后端驱动、可扩展的统一材料卡片展示契约。
 *
 * @param kind     材料展示卡片类型
 * @param subtitle 面向阅读的次级说明（如域名与条数、修订版本或服务连接名），可空
 * @param summary  干净纯文本摘要（最多 240 个 UTF-16 单位，不含裸 JSON），可空
 * @param url      安全公开主链接（仅允许 http/https），可空
 * @param items    结构化来源条目列表，非空且最多 8 条
 */
public record MaterialCard(
    MaterialCardKind kind,
    String subtitle,
    String summary,
    String url,
    List<MaterialCardItem> items) {
  public MaterialCard {
    Objects.requireNonNull(kind, "MaterialCard kind must not be null");
    subtitle =
        MaterialCardSanitizer.singleLine(subtitle, MaterialCardSanitizer.MAX_SUBTITLE_LENGTH);
    summary = MaterialCardSanitizer.summary(summary, MaterialCardSanitizer.MAX_SUMMARY_LENGTH);
    url = MaterialCardSanitizer.safeHttpUrl(url);
    items =
        CollectionUtils.isEmpty(items)
            ? List.of()
            : items.stream()
                .filter(Objects::nonNull)
                .limit(MaterialCardSanitizer.MAX_ITEMS)
                .toList();
  }
}
