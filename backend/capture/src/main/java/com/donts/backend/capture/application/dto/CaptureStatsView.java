package com.donts.backend.capture.application.dto;

/**
 * 收集箱卡片视图数量统计。
 *
 * @param total    全部未归档且未进入回收站的活跃卡片数
 * @param pinned   已置顶的活跃卡片数
 * @param archived 已归档且未进入回收站的卡片数
 * @param trashed  回收站中的卡片数
 */
public record CaptureStatsView(long total, long pinned, long archived, long trashed) {}
