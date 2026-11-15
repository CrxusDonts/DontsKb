package com.donts.backend.agent.infrastructure.persistence.sandbox;

import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.*;

/**
 * 检查点原操作、目标修订与临时引用SQL。
 */
@Mapper
public interface CheckpointMapper {
  /**
   * 可领取候选；实际删除前仍须claim重验。
   */
  String ELIGIBLE =
      "c.state<>'expired' AND c.expires_at<=now() AND c.cleanup_after<=now() AND t.status<>'running' AND NOT EXISTS(SELECT 1 FROM agent_sandbox_runs s WHERE s.task_id=c.task_id AND s.payload->>'checkpointId'=c.id AND s.status IN ('creating','running','closing','unknown')) AND NOT EXISTS(SELECT 1 FROM agent_workspace_checkpoints alias WHERE c.temporary_object_id IS NOT NULL AND alias.owner_id=c.owner_id AND alias.temporary_object_id=c.temporary_object_id AND alias.id<>c.id AND ((alias.state='saved' AND alias.expires_at>now()) OR EXISTS(SELECT 1 FROM agent_sandbox_runs active WHERE active.task_id=alias.task_id AND active.payload->>'checkpointId'=alias.id AND active.status IN ('creating','running','closing','unknown'))))";

  @Select(
      "SELECT payload::text FROM agent_workspace_checkpoints WHERE owner_id=#{owner} AND task_id=#{task} AND operation_id=#{operation}")
  String operation(String owner, String task, String operation);

  @Select(
      "SELECT payload::text FROM agent_workspace_checkpoints WHERE owner_id=#{owner} AND id=#{id}")
  String find(String owner, String id);

  @Select(
      "SELECT payload::text FROM agent_workspace_checkpoints WHERE owner_id=#{owner} AND task_id=#{task} AND goal_revision=#{revision} AND state IN ('saved','expiring','expired') ORDER BY created_at DESC,id DESC LIMIT 1")
  String latest(String owner, String task, long revision);

  @Insert(
      "INSERT INTO agent_workspace_checkpoints(id,owner_id,task_id,sandbox_run_id,goal_revision,operation_id,state,expires_at,payload) VALUES(#{id},#{owner},#{task},#{run},#{revision},#{operation},#{state},#{expires},CAST(#{payload} AS jsonb))")
  void insert(
      String id,
      String owner,
      String task,
      String run,
      long revision,
      String operation,
      String state,
      Instant expires,
      String payload);

  @Update(
      "UPDATE agent_workspace_checkpoints SET temporary_object_id=#{temporary},state=#{state},expires_at=#{expires},payload=CAST(#{payload} AS jsonb) WHERE owner_id=#{owner} AND id=#{id} AND (state NOT IN ('expiring','expired') OR #{state}='expired')")
  void save(
      String owner, String id, String temporary, String state, Instant expires, String payload);

  @Select(
      "SELECT c.payload::text FROM agent_workspace_checkpoints c JOIN agent_tasks t ON t.id=c.task_id AND t.owner_id=c.owner_id WHERE "
          + ELIGIBLE
          + " ORDER BY c.expires_at,c.id LIMIT 20")
  List<String> expired();

  @Update(
      "WITH locked AS MATERIALIZED (SELECT id,owner_id,status FROM agent_tasks WHERE id=#{task} AND owner_id=#{owner} FOR UPDATE) UPDATE agent_workspace_checkpoints c SET state='expiring',payload=jsonb_set(c.payload,'{state}','\"expiring\"'),cleanup_after=now()+interval '30 seconds' FROM locked t WHERE c.id=#{id} AND c.task_id=t.id AND c.owner_id=t.owner_id AND "
          + ELIGIBLE)
  int claimExpiration(String owner, String task, String id);

  @Update(
      "UPDATE agent_workspace_checkpoints SET cleanup_after=now()+interval '30 seconds' WHERE owner_id=#{owner} AND id=#{id} AND state='expiring'")
  void deferExpiration(String owner, String id);
}
