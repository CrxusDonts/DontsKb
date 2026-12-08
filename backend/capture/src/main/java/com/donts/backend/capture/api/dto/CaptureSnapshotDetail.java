package com.donts.backend.capture.api.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 卡片详情使用的完整网页快照视图（含干净正文 Markdown）。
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
public record CaptureSnapshotDetail(
    String status,
    String origin,
    String title,
    String description,
    String siteName,
    String author,
    String coverAssetId,
    Integer coverWidth,
    Integer coverHeight,
    String readableMarkdown,
    boolean hasReadableContent,
    String errorCode,
    Instant fetchedAt) {}
