package com.donts.backend.application.activity.dto;

import java.time.LocalDate;

/** 区间内有活动的自然日；统计投影的区间合计行使用空日期。 */
public record WorkspaceActivityDay(
    LocalDate date, long editedPages, long newCaptures, long activeConversations) {}
