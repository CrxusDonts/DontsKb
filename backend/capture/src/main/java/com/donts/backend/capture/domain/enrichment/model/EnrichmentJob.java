package com.donts.backend.capture.domain.enrichment.model;

/**
 * 后台认领到的单条 AI 理解任务。
 *
 * @param captureId  收集卡片主键
 * @param ownerId    可信账号归属
 * @param attempts   当前第几次尝试（从 1 开始）
 * @param leaseOwner 本次任务认领租约持有者标识
 */
public record EnrichmentJob(String captureId, String ownerId, int attempts, String leaseOwner) {}
