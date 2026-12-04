package com.donts.backend.agent.application.schedule;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Objects;
import org.springframework.scheduling.support.CronExpression;

/**
 * 五段 cron 以当地日历计算。日期、星期都受限时分别求下一次，取较早者。
 *
 * @param runAt 单次任务的绝对时间
 * @param zone 日历时区
 * @param alternatives 可能匹配的日历表达式
 */
public record ScheduleTiming(Instant runAt, ZoneId zone, List<CronExpression> alternatives) {
  public static ScheduleTiming parse(String type, String runAt, String cron, String timeZone) {
    try {
      if (timeZone == null || !ZoneId.getAvailableZoneIds().contains(timeZone)) {
        throw invalid();
      }
      ZoneId zone = ZoneId.of(timeZone);
      if ("once".equals(type) && runAt != null && cron == null) {
        Instant at = OffsetDateTime.parse(runAt).toInstant();
        if (at.isAfter(Instant.parse("9999-12-31T23:59:59Z"))) {
          throw invalid();
        }
        return new ScheduleTiming(at, zone, List.of());
      }
      if (!"cron".equals(type) || cron == null || runAt != null || cron.length() > 256) {
        throw invalid();
      }
      String[] parts = cron.strip().split("\\s+");
      if (parts.length != 5 || !cron.matches("[a-zA-Z0-9*, /\\-\\t]+")) {
        throw invalid();
      }
      if (!parts[2].startsWith("*") && !parts[4].startsWith("*")) {
        String[] byDate = parts.clone();
        byDate[4] = "*";
        parts[2] = "*";
        return new ScheduleTiming(null, zone, List.of(expression(byDate), expression(parts)));
      }
      return new ScheduleTiming(null, zone, List.of(expression(parts)));
    } catch (IllegalArgumentException | DateTimeException ex) {
      throw invalid();
    }
  }

  public Instant nextAfter(Instant now) {
    if (runAt != null) {
      if (!runAt.isAfter(now)) {
        throw invalid();
      }
      return runAt;
    }
    ZonedDateTime base = now.atZone(zone);
    return alternatives.stream()
        .map(expr -> expr.next(base))
        .filter(Objects::nonNull)
        .map(ZonedDateTime::toInstant)
        .min(Instant::compareTo)
        .orElseThrow(ScheduleTiming::invalid);
  }

  private static CronExpression expression(String[] fields) {
    return CronExpression.parse("0 " + String.join(" ", fields));
  }

  private static BusinessException invalid() {
    return new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
