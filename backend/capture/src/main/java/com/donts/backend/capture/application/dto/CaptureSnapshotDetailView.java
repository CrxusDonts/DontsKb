package com.donts.backend.capture.application.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/**
 * 卡片详情页使用的完整网页快照视图（含干净正文 Markdown）。
 *
 * @param status             快照任务状态（pending / ready / failed）
 * @param origin             快照内容来源（server / extension）
 * @param title              网页标题，未获取时为 null
 * @param description        网页描述，未获取时为 null
 * @param siteName           站点名称，未获取时为 null
 * @param author             作者名称，未获取时为 null
 * @param coverAssetId       已转存私有存储的封面图附件标识，无封面时为 null
 * @param coverWidth         封面图像素宽度，无封面时为 null
 * @param coverHeight        封面图像素高度，无封面时为 null
 * @param readableMarkdown   网页主文干净 Markdown，未获取时为 null
 * @param hasReadableContent 是否具备可读正文 Markdown
 * @param errorCode          失败原因编码，未失败时为 null
 * @param fetchedAt          抓取完成时刻，未完成时为 null
 */
@Builder
public record CaptureSnapshotDetailView(
    String status,
    String origin,
    @JsonInclude(JsonInclude.Include.ALWAYS) String title,
    @JsonInclude(JsonInclude.Include.ALWAYS) String description,
    @JsonInclude(JsonInclude.Include.ALWAYS) String siteName,
    @JsonInclude(JsonInclude.Include.ALWAYS) String author,
    @JsonInclude(JsonInclude.Include.ALWAYS) String coverAssetId,
    @JsonInclude(JsonInclude.Include.ALWAYS) Integer coverWidth,
    @JsonInclude(JsonInclude.Include.ALWAYS) Integer coverHeight,
    @JsonInclude(JsonInclude.Include.ALWAYS) String readableMarkdown,
    boolean hasReadableContent,
    @JsonInclude(JsonInclude.Include.ALWAYS) String errorCode,
    @JsonInclude(JsonInclude.Include.ALWAYS) Instant fetchedAt) {}
