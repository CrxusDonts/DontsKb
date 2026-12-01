package com.donts.backend.application.activity.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.LocalDate;
import java.util.List;
import lombok.Builder;

/** 区间去重合计与按自然日独立去重的稀疏序列。 */
@Builder
public record WorkspaceActivitySummary(
    LocalDate from,
    LocalDate to,
    long editedPages,
    long newCaptures,
    int activeDays,
    long activeConversations,
    long modelRequests,
    @JsonInclude(JsonInclude.Include.ALWAYS) Long knownTokens,
    long unknownRequests,
    @JsonInclude(JsonInclude.Include.ALWAYS) String topModel,
    List<WorkspaceActivityDay> days) {
  public WorkspaceActivitySummary {
    days = List.copyOf(days);
  }
}
