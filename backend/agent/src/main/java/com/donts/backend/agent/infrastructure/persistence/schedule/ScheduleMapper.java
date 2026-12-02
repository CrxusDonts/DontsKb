package com.donts.backend.agent.infrastructure.persistence.schedule;

import com.donts.backend.agent.application.schedule.dto.*;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.*;

/** 多实例共享的 PostgreSQL 计划与投递账本。领取先锁会话，与工具和管理接口同序。 */
@Mapper
public interface ScheduleMapper {
  /** 固定构造投影顺序。 */
  String FIELDS =
      "id,created_by_task_id,instruction,type,run_at,cron,time_zone,next_run_at,status,pause_reason,version";

  /** 列表和总数共享相同的账户、计划及投递边界。 */
  String RUNS_FROM =
      """
      FROM agent_schedules s JOIN agent_schedule_occurrences o ON o.schedule_id=s.id
      JOIN agent_tasks t ON t.id=o.task_id AND t.owner_id=s.owner_id AND t.conversation_id=s.conversation_id
      JOIN agent_conversations c ON c.id=s.conversation_id AND c.owner_id=s.owner_id
      WHERE s.owner_id=#{owner} AND (CAST(#{scheduleId} AS text) IS NULL OR s.id=#{scheduleId})
      """;

  @Select(
      """
      SELECT s.id,s.conversation_id,c.title AS conversation_title,s.created_by_task_id,
        s.instruction,s.type,s.run_at,s.cron,s.time_zone,s.next_run_at,s.status,s.pause_reason,s.version
      FROM agent_schedules s JOIN agent_conversations c ON c.id=s.conversation_id AND c.owner_id=s.owner_id
      WHERE s.owner_id=#{owner} ORDER BY s.created_at DESC,s.id LIMIT #{limit} OFFSET #{offset}
      """)
  List<AccountSchedule> accountSchedules(String owner, int offset, int limit);

  @Select("SELECT count(*) FROM agent_schedules WHERE owner_id=#{owner}")
  long countSchedules(String owner);

  @Select(
      """
      SELECT s.id AS schedule_id,s.created_by_task_id,s.conversation_id,c.title AS conversation_title,
        t.id AS task_id,o.scheduled_for,t.original_goal AS instruction,t.status,
        left(COALESCE(NULLIF(t.answer,''),t.blocker),300) AS result_summary
      """
          + RUNS_FROM
          + " ORDER BY o.scheduled_for DESC,o.task_id LIMIT #{limit} OFFSET #{offset}")
  List<ScheduleRun> runs(String owner, String scheduleId, int offset, int limit);

  @Select("SELECT count(*) " + RUNS_FROM)
  long countRuns(String owner, String scheduleId);

  @Select("SELECT clock_timestamp()")
  Instant now();

  @Select(
      """
      SELECT EXISTS (SELECT 1 FROM agent_tasks t JOIN agent_runs r ON r.task_id=t.id
        WHERE t.id=#{taskId} AND t.owner_id=#{ownerId} AND t.conversation_id=#{conversationId}
          AND t.session_digest=#{sessionDigest} AND r.id=#{runId} AND t.status='running'
          AND r.status='running' AND t.fence=#{fencing} AND r.fencing=#{fencing}
          AND t.goal_revision=#{goalRevision} AND r.goal_revision=#{goalRevision}
          AND r.lease_until>clock_timestamp()
          AND NOT EXISTS (SELECT 1 FROM agent_schedule_occurrences s WHERE s.task_id=t.id))
      """)
  boolean writableTask(RunLease lease);

  @Select(
      "SELECT "
          + FIELDS
          + " FROM agent_schedules WHERE owner_id=#{owner} AND conversation_id=#{conversation} ORDER BY created_at DESC,id")
  List<AgentSchedule> list(String owner, String conversation);

  @Select(
      "SELECT "
          + FIELDS
          + " FROM agent_schedules WHERE owner_id=#{owner} AND conversation_id=#{conversation} AND id=#{id}")
  AgentSchedule get(String owner, String conversation, String id);

  @Insert(
      """
      INSERT INTO agent_schedules(id,owner_id,conversation_id,created_by_task_id,session_digest,instruction,type,run_at,cron,time_zone,next_run_at,status)
      VALUES(#{schedule.id},#{owner},#{conversation},#{schedule.createdByTaskId},#{digest},#{schedule.instruction},#{schedule.type},
        #{schedule.runAt},#{schedule.cron},#{schedule.timeZone},#{schedule.nextRunAt},#{schedule.status})
      """)
  void insert(String owner, String conversation, String digest, AgentSchedule schedule);

  @Update(
      """
      UPDATE agent_schedules SET instruction=#{schedule.instruction},type=#{schedule.type},run_at=#{schedule.runAt},
        cron=#{schedule.cron},time_zone=#{schedule.timeZone},next_run_at=#{schedule.nextRunAt},status=#{schedule.status},pause_reason=#{schedule.pauseReason},
        version=#{schedule.version},session_digest=COALESCE(#{newDigest},session_digest),retry_after=null
      WHERE id=#{schedule.id} AND owner_id=#{owner} AND conversation_id=#{conversation}
      """)
  void update(String owner, String conversation, AgentSchedule schedule, String newDigest);

  @Select(
      "SELECT fingerprint,result::text AS result FROM agent_schedule_calls WHERE task_id=#{task} AND goal_revision=#{revision} AND call_id=#{callId}")
  ScheduleReceipt receipt(String task, long revision, String callId);

  @Insert(
      "INSERT INTO agent_schedule_calls(task_id,goal_revision,call_id,fingerprint,result) VALUES(#{task},#{revision},#{callId},#{fingerprint},CAST(#{result} AS jsonb))")
  void saveReceipt(String task, long revision, String callId, String fingerprint, String result);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      """
      SELECT s.id,s.owner_id,s.conversation_id,s.session_digest,s.version FROM agent_schedules s
      JOIN agent_conversations c ON c.id=s.conversation_id AND c.owner_id=s.owner_id
      WHERE s.status='active' AND s.next_run_at<=now() AND (s.retry_after IS NULL OR s.retry_after<=now())
      ORDER BY s.next_run_at,s.id LIMIT 1 FOR UPDATE OF c SKIP LOCKED
      """)
  DueSchedule claimDue();

  @Insert(
      "INSERT INTO agent_schedule_occurrences(schedule_id,scheduled_for,task_id) VALUES(#{schedule},#{scheduledFor},#{task})")
  void delivered(String schedule, Instant scheduledFor, String task);

  @Update(
      "UPDATE agent_schedules SET retry_after=now()+interval '30 seconds' WHERE id=#{id} AND version=#{version} AND status='active'")
  void defer(String id, long version);
}
