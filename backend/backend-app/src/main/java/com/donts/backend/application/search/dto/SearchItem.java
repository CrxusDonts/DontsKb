package com.donts.backend.application.search.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 按type区分的跨业务搜索结果；无关字段不输出，实际块标识和来源不凭空生成。
 *
 * @param type          document或capture
 * @param documentId    文档标识，仅文档结果提供
 * @param captureId     收集标识，仅收集结果提供
 * @param kind          收集材料类型
 * @param title         当前标题
 * @param snippet       最多180码点的命中上下文
 * @param sourceUrl     收集来源地址
 * @param sourceBlockId 实际命中的正文块标识
 * @param matchedBy     title、tag、body、note或raw
 * @param score         排序优先级3、2或1
 * @param updatedAt     当前更新时间
 */
@Builder
public record SearchItem(
    String type,
    String documentId,
    String captureId,
    String kind,
    String title,
    String snippet,
    String sourceUrl,
    String sourceBlockId,
    String matchedBy,
    int score,
    Instant updatedAt) {
  public String stableId() {
    return documentId == null ? captureId : documentId;
  }
}
