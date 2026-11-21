package com.donts.backend.capture.domain.snapshot.model;

import lombok.Builder;

/**
 * 后台认领到的单条网页快照处理任务。
 *
 * @param captureId        卡片主键
 * @param ownerId          可信账号归属
 * @param sourceUrl        卡片原始来源 URL
 * @param origin           快照来源（server / extension）
 * @param title            已有扩展标题提示
 * @param description      已有扩展描述提示
 * @param siteName         已有扩展站点名提示
 * @param author           已有扩展作者提示
 * @param coverImageUrl    已有待下载封面图 URL
 * @param readableMarkdown 已有扩展直传正文（非空时无需重抓 HTML）
 * @param attempts         当前第几次尝试（从 1 开始）
 * @param leaseOwner       本次任务认领租约持有者标识
 */
@Builder
public record SnapshotJob(
    String captureId,
    String ownerId,
    String sourceUrl,
    SnapshotOrigin origin,
    String title,
    String description,
    String siteName,
    String author,
    String coverImageUrl,
    String readableMarkdown,
    int attempts,
    String leaseOwner) {}
