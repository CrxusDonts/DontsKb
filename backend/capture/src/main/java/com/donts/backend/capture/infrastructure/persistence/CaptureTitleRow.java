package com.donts.backend.capture.infrastructure.persistence;

import lombok.Builder;

/** 复用卡片自身标题规则所需的最小输入，只按当前页内缺少标题的卡片读取。 */
@Builder
public record CaptureTitleRow(
    String id, String kind, String title, String rawText, String sourceUrl, String snapshotTitle) {}
