package com.donts.backend.application.activity;

import com.donts.backend.agent.api.WorkspaceActivityPort;
import com.donts.backend.application.activity.dto.WorkspaceActivityItem;
import com.donts.backend.application.activity.dto.WorkspaceActivitySummary;
import com.donts.backend.common.dto.PageResult;
import java.time.LocalDate;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 将 {@code backend-app} 的工作区活动查询服务适配为 {@code agent} 模块只读端口。 */
@Component
@RequiredArgsConstructor
public class WorkspaceActivityPortAdapter implements WorkspaceActivityPort {
  private final WorkspaceActivityService service;

  @Override
  public ActivitySummaryView summary(String ownerId, String range, String timeZone) {
    WorkspaceActivitySummary view = service.summary(ownerId, range, timeZone);
    return ActivitySummaryView.builder()
        .from(view.from())
        .to(view.to())
        .editedPages(view.editedPages())
        .newCaptures(view.newCaptures())
        .activeDays(view.activeDays())
        .activeConversations(view.activeConversations())
        .modelRequests(view.modelRequests())
        .knownTokens(view.knownTokens())
        .unknownRequests(view.unknownRequests())
        .topModel(view.topModel())
        .days(
            view.days().stream()
                .map(
                    d ->
                        new ActivityDayCount(
                            d.date(), d.editedPages(), d.newCaptures(), d.activeConversations()))
                .toList())
        .build();
  }

  @Override
  public ActivityDayPageView day(String ownerId, LocalDate date, String timeZone, int page) {
    PageResult<WorkspaceActivityItem> result = service.day(ownerId, date, timeZone, page);
    return new ActivityDayPageView(
        result.items().stream()
            .map(item -> new ActivityItemView(item.kind(), item.id(), item.title()))
            .toList(),
        result.total(),
        result.page(),
        result.pageSize());
  }
}
