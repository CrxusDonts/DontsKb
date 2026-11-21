package com.donts.backend.capture.domain.snapshot.model;

import java.time.Instant;
import lombok.Builder;

/**
 * 收集卡片关联的网页正文与封面图快照领域状态。
 *
 * @param captureId        收集卡片标识
 * @param ownerId          可信所属账号标识
 * @param status           快照任务状态（pending / ready / failed）
 * @param origin           快照来源（server / extension）
 * @param title            提取或直传网页标题
 * @param description      提取或直传网页简介
 * @param siteName         站点名称
 * @param author           作者名称
 * @param coverAssetId     已转存私有 S3 的封面图附件标识
 * @param coverWidth       封面图像素宽度
 * @param coverHeight      封面图像素高度
 * @param coverImageUrl    待下载的远端封面图地址（完成后可清空）
 * @param readableMarkdown 干净网页主文 Markdown
 * @param errorCode        失败时的受控错误编码
 * @param attempts         累计尝试次数
 * @param fetchedAt        抓取完成时刻
 * @param updatedAt        最近状态更新时刻
 */
@Builder
public record CaptureSnapshot(
    String captureId,
    String ownerId,
    SnapshotStatus status,
    SnapshotOrigin origin,
    String title,
    String description,
    String siteName,
    String author,
    String coverAssetId,
    Integer coverWidth,
    Integer coverHeight,
    String coverImageUrl,
    String readableMarkdown,
    String errorCode,
    int attempts,
    Instant fetchedAt,
    Instant updatedAt) {
  public boolean hasReadableContent() {
    return readableMarkdown != null && !readableMarkdown.isBlank();
  }
}
