package com.donts.backend.capture.domain.model;

import java.time.Instant;

/**
 * 收集列表键值游标定位锚点。
 *
 * @param pinned    上一页末项的置顶标记
 * @param createdAt 上一页末项的创建时刻
 * @param trashedAt 上一页末项的回收时刻（回收站视图使用）
 * @param id        上一页末项的卡片主键
 */
public record CapturePageCursor(boolean pinned, Instant createdAt, Instant trashedAt, String id) {}
