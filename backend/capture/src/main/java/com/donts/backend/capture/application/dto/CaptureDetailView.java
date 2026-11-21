package com.donts.backend.capture.application.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 收集箱单张卡片完整详情视图（包含完整网页快照 Markdown 与有序追记列表）。
 *
 * @param id             卡片标识
 * @param kind           材料类型（note / link / quote / image）
 * @param rawText        原始输入文本
 * @param sourceUrl      可选来源 URL
 * @param sourceHostname 来源主机名，无来源时为 null
 * @param title          用户标题，未设置时为 null
 * @param displayTitle   派生或用户指定的展示标题
 * @param pinned         是否置顶
 * @param archived       是否已归档
 * @param revision       单调递增修订号
 * @param assets         附件列表（含图片宽高）
 * @param tags           标签列表（含 user / ai 来源）
 * @param snapshot       完整网页快照视图，无来源 URL 时为 null
 * @param enrichment     AI 理解状态与摘要视图，未调度时为 null
 * @param entryCount     追记总数
 * @param entries        按创建时间升序排列的完整追记列表
 * @param trashedAt      回收时刻，未回收为 null
 * @param createdAt      创建时刻
 * @param updatedAt      用户操作更新时刻
 */
@Builder
public record CaptureDetailView(
    String id,
    String kind,
    String rawText,
    @JsonInclude(JsonInclude.Include.ALWAYS) String sourceUrl,
    @JsonInclude(JsonInclude.Include.ALWAYS) String sourceHostname,
    @JsonInclude(JsonInclude.Include.ALWAYS) String title,
    String displayTitle,
    boolean pinned,
    boolean archived,
    long revision,
    List<CaptureAssetView> assets,
    List<CaptureTagView> tags,
    @JsonInclude(JsonInclude.Include.ALWAYS) CaptureSnapshotDetailView snapshot,
    @JsonInclude(JsonInclude.Include.ALWAYS) CaptureEnrichmentView enrichment,
    int entryCount,
    List<CaptureEntryView> entries,
    @JsonInclude(JsonInclude.Include.ALWAYS) Instant trashedAt,
    Instant createdAt,
    Instant updatedAt) {
  public CaptureDetailView {
    assets = assets == null ? List.of() : List.copyOf(assets);
    tags = tags == null ? List.of() : List.copyOf(tags);
    entries = entries == null ? List.of() : List.copyOf(entries);
  }
}
