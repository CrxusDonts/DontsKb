package com.donts.backend.application.activity;

import com.donts.backend.application.activity.dto.ModelActivity;
import com.donts.backend.application.activity.dto.WorkspaceActivityDay;
import com.donts.backend.application.activity.dto.WorkspaceActivityItem;
import com.donts.backend.application.activity.dto.WorkspaceActivityRow;
import com.donts.backend.application.activity.dto.WorkspaceActivitySummary;
import com.donts.backend.capture.api.CaptureTitlesApi;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** 将账号范围内的对象活动和模型用量组装为同一事务快照。 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
public class WorkspaceActivityService {
  private static final int PAGE_SIZE = 50;
  private static final Set<String> ZONES = ZoneId.getAvailableZoneIds();
  private final WorkspaceActivityMapper activity;
  private final CaptureTitlesApi captureTitles;
  // 仅有 JDK 白名单中的名字可以加入，PostgreSQL 支持的时区在进程生命周期内稳定。
  private final Set<String> databaseZones = ConcurrentHashMap.newKeySet();

  public WorkspaceActivitySummary summary(String owner, String range, String timeZone) {
    ZoneId zone = zone(timeZone);
    LocalDate today = LocalDate.now(zone);
    LocalDate first =
        switch (range) {
          case "7d" -> today.minusDays(6);
          case "30d" -> today.minusDays(29);
          case "all" -> null;
          default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
        };
    Instant start = first == null ? null : first.atStartOfDay(zone).toInstant();
    Instant end = today.plusDays(1).atStartOfDay(zone).toInstant();
    List<WorkspaceActivityDay> rows = activity.counts(owner, start, end, timeZone);
    // GROUPING SETS 总会返回一条合计；其他行已经按日期升序排列。
    WorkspaceActivityDay total = rows.getLast();
    List<WorkspaceActivityDay> days = rows.subList(0, rows.size() - 1);
    if (first == null) {
      first = days.isEmpty() ? today : days.getFirst().date();
    }
    long activeDays =
        days.stream().filter(day -> day.editedPages() > 0 || day.newCaptures() > 0).count();
    ModelActivity model = activity.models(owner, start, end);
    return WorkspaceActivitySummary.builder()
        .from(first)
        .to(today)
        .editedPages(total.editedPages())
        .newCaptures(total.newCaptures())
        .activeDays(Math.toIntExact(activeDays))
        .activeConversations(total.activeConversations())
        .modelRequests(model.modelRequests())
        .knownTokens(model.knownTokens())
        .unknownRequests(model.unknownRequests())
        .topModel(model.topModel())
        .days(days)
        .build();
  }

  public PageResult<WorkspaceActivityItem> day(
      String owner, LocalDate date, String timeZone, int page) {
    if (page < 1 || date.getYear() < 1 || date.getYear() > 9999) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ZoneId zone = zone(timeZone);
    Instant start = date.atStartOfDay(zone).toInstant();
    Instant end = date.plusDays(1).atStartOfDay(zone).toInstant();
    long offset = (page - 1L) * PAGE_SIZE;
    List<WorkspaceActivityRow> rows = activity.items(owner, start, end, PAGE_SIZE, offset);
    WorkspaceActivityRow first = rows.getFirst();
    if (first.kind() == null) {
      return new PageResult<>(List.of(), first.total(), page, PAGE_SIZE);
    }

    // 只为本页缺少标题的收集批量补齐展示名称。
    List<String> unnamedCaptures =
        rows.stream()
            .filter(
                item ->
                    "capture".equals(item.kind())
                        && (item.title() == null || item.title().isBlank()))
            .map(WorkspaceActivityRow::id)
            .toList();
    Map<String, String> titles = captureTitles.displayTitles(owner, unnamedCaptures);
    List<WorkspaceActivityItem> labeled =
        rows.stream()
            .map(
                row -> {
                  String title =
                      "capture".equals(row.kind())
                          ? titles.getOrDefault(row.id(), row.title())
                          : row.title();
                  return new WorkspaceActivityItem(row.kind(), row.id(), title);
                })
            .toList();
    return new PageResult<>(labeled, first.total(), page, PAGE_SIZE);
  }

  private ZoneId zone(String timeZone) {
    if (!ZONES.contains(timeZone)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (!databaseZones.contains(timeZone)) {
      if (!activity.supportsZone(timeZone)) throw new BusinessException(ErrorCode.INVALID_INPUT);
      databaseZones.add(timeZone);
    }
    return ZoneId.of(timeZone);
  }
}
