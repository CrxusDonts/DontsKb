package com.donts.backend.capture.domain.model;

/**
 * 账号级收集箱卡片数量统计。
 *
 * @param total    全部未归档且未进入回收站的活跃卡片数
 * @param pinned   活跃卡片中已置顶的卡片数
 * @param archived 已归档且未进入回收站的卡片数
 * @param trashed  回收站中的卡片数
 */
public record CaptureStats(long total, long pinned, long archived, long trashed) {}
