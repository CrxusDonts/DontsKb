package com.donts.backend.agent.infrastructure.persistence.sandbox;

import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.*;

/**
 * 沙箱授权及产品运行账本SQL；不执行远端I/O。
 */
@Mapper
public interface SandboxMapper {
  @Update(
      "UPDATE agent_tasks SET attributes=jsonb_set(attributes,'{sandbox}',(attributes->'sandbox')||jsonb_build_object('activated',true,'templateId',COALESCE(attributes->'sandbox'->>'templateId',CAST(#{template} AS text))),true) WHERE id=#{task} AND owner_id=#{owner} AND jsonb_exists(attributes,'sandbox')")
  int activate(String owner, String task, String template);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "UPDATE agent_sandbox_runs SET cleanup_until=clock_timestamp()+interval '20 seconds',cleanup_token=cleanup_token+1 WHERE id=#{id} AND cleanup_until<=clock_timestamp() AND status IN ('creating','running','idle','closing','unknown') RETURNING cleanup_token")
  Long claimCleanup(String id);

  @Select(
      "SELECT GREATEST(0,#{maxActiveMillis}-COALESCE((SELECT SUM(CASE WHEN r.status='running' AND r.fencing=t.fence THEN GREATEST(r.active_millis,EXTRACT(EPOCH FROM(clock_timestamp()-r.started_at))*1000)::bigint ELSE r.active_millis END) FROM agent_runs r WHERE r.task_id=t.id AND r.budget_epoch=t.budget_epoch),0)) FROM agent_tasks t WHERE t.id=#{task} AND t.owner_id=#{owner}")
  Long remainingMillis(
      @Param("owner") String owner,
      @Param("task") String task,
      @Param("maxActiveMillis") long maxActiveMillis);

  @Update(
      "UPDATE agent_tasks SET attributes=jsonb_set(attributes,'{sandbox}',jsonb_build_object('options',CAST(#{options} AS jsonb),'templateId',CAST(#{template} AS text),'activated',false),true) WHERE id=#{task} AND owner_id=#{owner} AND NOT jsonb_exists(attributes,'sandbox')")
  int admit(String owner, String task, String options, String template);

  @Select(
      "SELECT (attributes->'sandbox'->'options')::text FROM agent_tasks WHERE id=#{task} AND owner_id=#{owner}")
  String options(String owner, String task);

  @Select(
      "SELECT attributes->'sandbox'->>'templateId' FROM agent_tasks WHERE id=#{task} AND owner_id=#{owner}")
  String template(String owner, String task);

  @Select("SELECT budget_epoch FROM agent_tasks WHERE id=#{task} AND owner_id=#{owner}")
  Integer epoch(String owner, String task);

  @Select(
      "SELECT payload::text FROM agent_sandbox_runs WHERE owner_id=#{owner} AND status IN ('creating','running','idle','closing','unknown') LIMIT 1")
  String activeOwner(String owner);

  @Select("SELECT payload::text FROM agent_sandbox_runs WHERE id=#{id} AND owner_id=#{owner}")
  String find(String owner, String id);

  @Select(
      "SELECT payload::text FROM agent_sandbox_runs WHERE task_id=#{task} AND owner_id=#{owner} ORDER BY created_at DESC,id DESC LIMIT 1")
  String latest(String owner, String task);

  @Insert(
      "INSERT INTO agent_sandbox_runs(id,owner_id,task_id,agent_run_id,operation_id,status,deadline,revision,payload,conversation_id,idle_until,allow_internet) VALUES(#{id},#{owner},#{task},#{run},#{operation},#{status},#{deadline},1,CAST(#{payload} AS jsonb),#{conversationId},#{idleUntil},#{allowInternet})")
  void insert(
      String id,
      String owner,
      String task,
      String run,
      String operation,
      String status,
      Instant deadline,
      String payload,
      String conversationId,
      Instant idleUntil,
      boolean allowInternet);

  @Update(
      "UPDATE agent_sandbox_runs SET status=#{status},deadline=#{deadline},idle_until=#{idleUntil},revision=#{revision}+1,payload=CAST(#{payload} AS jsonb),updated_at=now() WHERE id=#{id} AND owner_id=#{owner} AND revision=#{revision}")
  int save(
      String owner,
      String id,
      String status,
      long revision,
      String payload,
      Instant deadline,
      Instant idleUntil);

  @Select(
      "SELECT EXISTS(SELECT 1 FROM agent_tasks WHERE owner_id=#{owner} AND id=#{task} AND superseded_by_task_id IS NOT NULL)")
  boolean isTaskSuperseded(@Param("owner") String owner, @Param("task") String task);

  @Select(
      "SELECT s.payload::text FROM agent_sandbox_runs s JOIN agent_tasks t ON t.id=s.task_id LEFT JOIN agent_runs r ON r.id=s.agent_run_id WHERE s.status IN ('creating','running','idle','closing','unknown') AND s.cleanup_until<=clock_timestamp() AND ((s.status='idle' AND (t.superseded_by_task_id IS NOT NULL OR s.idle_until IS NULL OR s.idle_until<=clock_timestamp() OR s.deadline<=clock_timestamp())) OR (s.status<>'idle' AND (s.status='closing' OR (s.status='unknown' AND COALESCE(s.payload->>'outcome','')<>'creation_dispatched') OR s.deadline<=clock_timestamp() OR t.status<>'running' OR r.status<>'running' OR r.lease_until<=clock_timestamp() OR (s.payload->>'goalRevision')::bigint<>t.goal_revision))) ORDER BY s.updated_at LIMIT 20")
  List<String> cleanupCandidates();
}
