package com.donts.backend.agent.interfaces.http.conversation;

import com.donts.backend.agent.application.schedule.AgentSchedules;
import com.donts.backend.agent.application.schedule.dto.AccountSchedule;
import com.donts.backend.agent.application.schedule.dto.AgentSchedule;
import com.donts.backend.agent.application.schedule.dto.ScheduleChange;
import com.donts.backend.agent.application.schedule.dto.ScheduleRun;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.dto.PageResult;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

/** 当前登录账号在原会话内管理已建立的定时计划。 */
@RestController
@RequestMapping("/api/v1/agent")
@RequiredArgsConstructor
public class AgentScheduleController {
  /** 计划用例。 */
  private final AgentSchedules schedules;

  @GetMapping("/schedules")
  public ApiResponse<PageResult<AccountSchedule>> accountSchedules(
      @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int pageSize) {
    return ApiResponse.success(schedules.accountSchedules(page, pageSize));
  }

  @GetMapping("/schedules/runs")
  public ApiResponse<PageResult<ScheduleRun>> runs(
      @RequestParam(required = false) String scheduleId,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize) {
    return ApiResponse.success(schedules.runs(scheduleId, page, pageSize));
  }

  @GetMapping("/conversations/{id}/schedules")
  public ApiResponse<List<AgentSchedule>> list(@PathVariable String id) {
    return ApiResponse.success(schedules.list(id));
  }

  @PostMapping("/conversations/{id}/schedules/{scheduleId}/changes")
  public ApiResponse<AgentSchedule> change(
      @PathVariable String id,
      @PathVariable String scheduleId,
      @RequestBody ScheduleChange change) {
    return ApiResponse.success(schedules.change(id, scheduleId, change));
  }
}
