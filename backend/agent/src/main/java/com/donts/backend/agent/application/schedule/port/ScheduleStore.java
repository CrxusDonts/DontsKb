package com.donts.backend.agent.application.schedule.port;

import com.donts.backend.agent.application.schedule.dto.*;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.common.dto.PageResult;
import java.time.Instant;
import java.util.List;

/** 计划、投递去重与工具操作回执的持久化边界。所有修改先锁所属会话。 */
public interface ScheduleStore {
  Instant now();

  boolean writableTask(RunLease lease);

  PageResult<AccountSchedule> accountSchedules(String owner, int page, int pageSize);

  PageResult<ScheduleRun> runs(String owner, String scheduleId, int page, int pageSize);

  List<AgentSchedule> list(String owner, String conversation);

  AgentSchedule get(String owner, String conversation, String id);

  AgentSchedule insert(String owner, String conversation, String digest, AgentSchedule schedule);

  AgentSchedule update(String owner, String conversation, AgentSchedule schedule, String newDigest);

  ScheduleReceipt receipt(String task, long revision, String callId);

  void saveReceipt(String task, long revision, String callId, String fingerprint, String result);

  DueSchedule claimDue();

  void delivered(String schedule, Instant scheduledFor, String task);

  void defer(String id, long version);
}
