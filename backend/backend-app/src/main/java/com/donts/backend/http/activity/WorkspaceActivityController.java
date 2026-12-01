package com.donts.backend.http.activity;

import com.donts.backend.application.activity.WorkspaceActivityService;
import com.donts.backend.application.activity.dto.WorkspaceActivityItem;
import com.donts.backend.application.activity.dto.WorkspaceActivitySummary;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.identity.api.CurrentActor;
import java.time.LocalDate;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 当前登录账号的工作区活动与按日导航入口。 */
@RestController
@RequestMapping("/api/v1/workspace/activity")
@RequiredArgsConstructor
public class WorkspaceActivityController {
  private final CurrentActor actor;
  private final WorkspaceActivityService activity;

  @GetMapping
  public ApiResponse<WorkspaceActivitySummary> summary(
      @RequestParam String range, @RequestParam String timeZone) {
    return ApiResponse.success(activity.summary(actor.requireUserId(), range, timeZone));
  }

  @GetMapping("/day")
  public ApiResponse<PageResult<WorkspaceActivityItem>> day(
      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
      @RequestParam String timeZone,
      @RequestParam(defaultValue = "1") int page) {
    return ApiResponse.success(activity.day(actor.requireUserId(), date, timeZone, page));
  }
}
