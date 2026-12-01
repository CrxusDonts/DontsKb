package com.donts.backend.agent.schedule;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.schedule.ScheduleTiming;
import com.donts.backend.common.error.BusinessException;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class ScheduleTimingTest {
  @Test
  void fiveFieldCronUsesLocalCalendarAndSkipsMissingSpringHour() {
    var timing = ScheduleTiming.parse("cron", null, "30 2 * * *", "America/New_York");
    assertThat(timing.nextAfter(Instant.parse("2026-03-07T07:30:00Z")))
        .isEqualTo(Instant.parse("2026-03-09T06:30:00Z"));
  }

  @Test
  void restrictedMonthDayOrWeekdayBothMatch() {
    var timing = ScheduleTiming.parse("cron", null, "0 9 1 * MON", "Asia/Shanghai");
    assertThat(timing.nextAfter(Instant.parse("2026-11-30T01:00:00Z")))
        .isEqualTo(Instant.parse("2026-12-01T01:00:00Z"));
  }

  @Test
  void sundayZeroAndSevenSelectTheSameOccurrence() {
    Instant saturday = Instant.parse("2026-12-05T00:00:00Z");
    for (String day : java.util.List.of("0", "7", "SUN")) {
      var timing = ScheduleTiming.parse("cron", null, "0 9 * * " + day, "Asia/Shanghai");
      assertThat(timing.nextAfter(saturday)).isEqualTo(Instant.parse("2026-12-06T01:00:00Z"));
    }
  }

  @Test
  void impossibleAndZeroStepSchedulesAreRejectedWithoutDispatch() {
    Instant now = Instant.parse("2026-11-30T01:00:00Z");
    assertThatThrownBy(() -> ScheduleTiming.parse("cron", null, "0 0 31 2 *", "UTC").nextAfter(now))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> ScheduleTiming.parse("cron", null, "*/0 * * * *", "UTC"))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void rejectsInvalidTimeZoneInvalidDateAndSecondsField() {
    assertThatThrownBy(() -> ScheduleTiming.parse("cron", null, "0 0 9 * * *", "UTC"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> ScheduleTiming.parse("cron", null, "* * * * *", "Europe/Bogus"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> ScheduleTiming.parse("once", "tomorrow", null, "UTC"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                ScheduleTiming.parse("once", "2025-01-01T00:00:00Z", null, "UTC")
                    .nextAfter(Instant.parse("2026-11-30T01:00:00Z")))
        .isInstanceOf(BusinessException.class);
  }
}
