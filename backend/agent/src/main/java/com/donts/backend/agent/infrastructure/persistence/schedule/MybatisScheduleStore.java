package com.donts.backend.agent.infrastructure.persistence.schedule;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.schedule.dto.*;
import com.donts.backend.agent.application.schedule.port.ScheduleStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.common.dto.PageResult;
import java.time.Instant;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** 每次持久状态变更原子追加会话事件，返回数据库精度下的计划回执。 */
@Repository
@RequiredArgsConstructor
public class MybatisScheduleStore implements ScheduleStore {
  /** 计划、工具回执和投递记录。 */
  private final ScheduleMapper mapper;

  /** 会话序号与提交后的 SSE 通知。 */
  private final ConversationEvents events;

  @Override
  public Instant now() {
    return mapper.now();
  }

  @Override
  public boolean writableTask(RunLease lease) {
    return mapper.writableTask(lease);
  }

  @Override
  public PageResult<AccountSchedule> accountSchedules(String owner, int page, int pageSize) {
    List<AccountSchedule> rows = mapper.accountSchedules(owner, (page - 1) * pageSize, pageSize);
    return new PageResult<>(rows, mapper.countSchedules(owner), page, pageSize);
  }

  @Override
  public PageResult<ScheduleRun> runs(String owner, String scheduleId, int page, int pageSize) {
    List<ScheduleRun> rows = mapper.runs(owner, scheduleId, (page - 1) * pageSize, pageSize);
    return new PageResult<>(rows, mapper.countRuns(owner, scheduleId), page, pageSize);
  }

  @Override
  public List<AgentSchedule> list(String owner, String conversation) {
    return mapper.list(owner, conversation);
  }

  @Override
  public AgentSchedule get(String owner, String conversation, String id) {
    return mapper.get(owner, conversation, id);
  }

  @Override
  @Transactional(propagation = Propagation.MANDATORY)
  public AgentSchedule insert(
      String owner, String conversation, String digest, AgentSchedule schedule) {
    mapper.insert(owner, conversation, digest, schedule);
    return notifyChanged(owner, conversation, schedule.id());
  }

  @Override
  @Transactional(propagation = Propagation.MANDATORY)
  public AgentSchedule update(
      String owner, String conversation, AgentSchedule schedule, String newDigest) {
    mapper.update(owner, conversation, schedule, newDigest);
    return notifyChanged(owner, conversation, schedule.id());
  }

  private AgentSchedule notifyChanged(String owner, String conversation, String id) {
    EventPayload payload = EventPayload.builder().build();
    events.appendConversationEvent(conversation, ConversationEventKind.SCHEDULE_CHANGED, payload);
    return mapper.get(owner, conversation, id);
  }

  @Override
  public ScheduleReceipt receipt(String task, long revision, String callId) {
    return mapper.receipt(task, revision, callId);
  }

  @Override
  public void saveReceipt(
      String task, long revision, String callId, String fingerprint, String result) {
    mapper.saveReceipt(task, revision, callId, fingerprint, result);
  }

  @Override
  public DueSchedule claimDue() {
    return mapper.claimDue();
  }

  @Override
  public void delivered(String schedule, Instant scheduledFor, String task) {
    mapper.delivered(schedule, scheduledFor, task);
  }

  @Override
  public void defer(String id, long version) {
    mapper.defer(id, version);
  }
}
